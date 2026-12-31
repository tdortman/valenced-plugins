@file:JvmName("ShikiCustomThemes")

package com.tdortman.shikicustomthemes

import android.app.Dialog
import android.content.Context
import app.valenced.bridge.asDelegate
import app.valenced.plugins.plugin
import app.valenced.xposed.api.DexFinder
import app.valenced.xposed.api.registerNativeMethod
import de.robv.android.xposed.XC_MethodHook
import de.robv.android.xposed.XposedBridge
import java.lang.reflect.Modifier

private const val SHIKI_CODE_VIEWER_CLASS =
    "me.palmdevs.valenced.shikicodeblocks.CodeViewerKt"

/**
 * Native Android half of `com.tdortman.shiki-custom-themes`.
 *
 * Hooks `palmdevs.shiki-codeblocks`'s code viewer dialog to add pinch-to-zoom,
 * a tap-to-reset zoom indicator, and a line-wrap toggle, and exposes the same
 * native viewer to JS (used for View Raw message JSON).
 */
@Suppress("UNUSED")
val shikiCustomThemes =
    plugin {
        val showViewerDepth = ThreadLocal<Int>()
        var unhooks = emptyList<XC_MethodHook.Unhook>()

        start {
            val codeViewerClass =
                runCatching {
                    Class.forName(
                        SHIKI_CODE_VIEWER_CLASS,
                        false,
                        CodeViewerZoom::class.java.classLoader,
                    )
                }.onFailure {
                    log.w("Shiki CodeViewerKt not found; code viewer zoom disabled: ${it.message}")
                }.getOrNull()

            val codeFont = resolveShikiCodeFont(codeViewerClass, dexFinder)

            registerNativeMethod("com.tdortman.shiki.openViewer") { args ->
                val payload by args.asDelegate().string()
                withAppActivity { activity ->
                    activity.runOnUiThread {
                        runCatching {
                            showCustomCodeViewer(activity, payload, codeFont)
                        }.onFailure {
                            log.e("Failed to open native code viewer", it)
                        }
                    }
                }
                true
            }

            if (codeViewerClass == null) return@start

            // Match only the top-level `showCodeViewer` entry point, never local helpers like `showCodeViewer$px`.
            val showMethods =
                codeViewerClass.declaredMethods.filter {
                    it.name == "showCodeViewer" &&
                        Modifier.isPublic(it.modifiers) &&
                        Modifier.isStatic(it.modifiers)
                }
            if (showMethods.isEmpty()) {
                log.w("No public static showCodeViewer method found on $SHIKI_CODE_VIEWER_CLASS")
                return@start
            }

            val scopeHook =
                object : XC_MethodHook() {
                    override fun beforeHookedMethod(param: MethodHookParam) {
                        showViewerDepth.set((showViewerDepth.get() ?: 0) + 1)
                    }

                    override fun afterHookedMethod(param: MethodHookParam) {
                        val next = (showViewerDepth.get() ?: 1) - 1
                        if (next <= 0) showViewerDepth.remove() else showViewerDepth.set(next)
                    }
                }

            val dialogShowMethod = Dialog::class.java.getDeclaredMethod("show")
            val dialogHook =
                object : XC_MethodHook() {
                    override fun afterHookedMethod(param: MethodHookParam) {
                        if ((showViewerDepth.get() ?: 0) <= 0) return
                        val dialog = param.thisObject as? Dialog ?: return
                        runCatching {
                            CodeViewerZoom.attach(dialog)
                        }.onFailure {
                            log.e("Failed to attach code viewer zoom controls", it)
                        }
                    }
                }

            unhooks =
                buildList {
                    showMethods.forEach { method ->
                        add(XposedBridge.hookMethod(method, scopeHook))
                    }
                    add(XposedBridge.hookMethod(dialogShowMethod, dialogHook))
                }
            log.i("Hooked Shiki code viewer (${showMethods.size} method(s))")
        }

        stop {
            for (unhook in unhooks) unhook.unhook()
            unhooks = emptyList()
            showViewerDepth.remove()
            CodeViewerZoom.resetSessionState()
        }
    }

@Suppress("UNCHECKED_CAST")
private fun resolveShikiCodeFont(
    codeViewerClass: Class<*>?,
    dexFinder: DexFinder,
): ((Context) -> Any)? =
    runCatching {
        val method =
            codeViewerClass?.getDeclaredMethod("codeFontOf", DexFinder::class.java)
                ?: return@runCatching null
        method.invoke(null, dexFinder) as? ((Context) -> Any)
    }.getOrNull()
