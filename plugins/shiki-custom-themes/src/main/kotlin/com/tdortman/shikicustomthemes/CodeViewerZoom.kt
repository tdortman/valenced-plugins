package com.tdortman.shikicustomthemes

import android.app.Dialog
import android.graphics.Typeface
import android.os.Build
import android.util.TypedValue
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy
import java.util.WeakHashMap
import kotlin.math.abs
import kotlin.math.roundToInt

internal const val DEFAULT_TEXT_SIZE_SP = 13f
internal const val MIN_TEXT_SIZE_SP = 6f
internal const val MAX_TEXT_SIZE_SP = 28f
private const val ZOOM_STEP_EPSILON_SP = 0.05f
private const val ZOOM_BADGE_THRESHOLD_SP = 0.25f

/**
 * Pure zoom calculations kept separate from Android views so they are easy to test.
 */
internal fun computeZoomedSp(
    currentSp: Float,
    scaleFactor: Float,
): Float {
    if (!scaleFactor.isFinite() || scaleFactor <= 0f) return currentSp
    return (currentSp * scaleFactor).coerceIn(MIN_TEXT_SIZE_SP, MAX_TEXT_SIZE_SP)
}

internal fun computeZoomScrollOffset(
    oldScroll: Int,
    focusInViewport: Float,
    paddingStart: Int,
    ratio: Float,
): Int {
    if (!ratio.isFinite() || ratio <= 0f) return oldScroll.coerceAtLeast(0)
    val contentPoint = oldScroll + focusInViewport - paddingStart
    return (contentPoint * ratio + paddingStart - focusInViewport)
        .roundToInt()
        .coerceAtLeast(0)
}

internal fun formatZoomPercent(
    textSizeSp: Float,
    baseSp: Float = DEFAULT_TEXT_SIZE_SP,
): String {
    val safeBase = if (baseSp.isFinite() && baseSp > 0f) baseSp else DEFAULT_TEXT_SIZE_SP
    return "${((textSizeSp / safeBase) * 100f).roundToInt()}%"
}

/**
 * Enhances Shiki Codeblocks' modal code viewer dialog with pinch-to-zoom,
 * a tap-to-reset zoom percentage indicator, and a line-wrap toggle.
 */
internal object CodeViewerZoom {
    private val attached = WeakHashMap<Dialog, Boolean>()
    private var lastTextSizeSp = DEFAULT_TEXT_SIZE_SP

    fun resetSessionState() {
        lastTextSizeSp = DEFAULT_TEXT_SIZE_SP
    }

    fun attach(dialog: Dialog) {
        if (attached.put(dialog, true) == true) return

        val window = dialog.window ?: return
        val content = dialog.findViewById<ViewGroup>(android.R.id.content) ?: return
        val scrollView = findFirst<ScrollView>(content) ?: return
        val hScrollView = findFirst<HorizontalScrollView>(scrollView) ?: return
        val codeView = findFirst<TextView>(hScrollView) ?: return

        val card = scrollView.parent as? LinearLayout
        val header = card?.getChildAt(0) as? LinearLayout

        val metrics = dialog.context.resources.displayMetrics
        val dp = metrics.density

        fun px(value: Int) = (value * dp).toInt()

        val baseSp =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                TypedValue.deriveDimension(
                    TypedValue.COMPLEX_UNIT_SP,
                    codeView.textSize,
                    metrics,
                )
            } else {
                @Suppress("DEPRECATION")
                val scaledDensity = metrics.scaledDensity.takeIf { it.isFinite() && it > 0f } ?: dp
                codeView.textSize / scaledDensity
            }.takeIf { it.isFinite() && it > 0f } ?: DEFAULT_TEXT_SIZE_SP

        var currentSp = lastTextSizeSp.coerceIn(MIN_TEXT_SIZE_SP, MAX_TEXT_SIZE_SP)
        var wrapped = false

        val fgColor =
            header?.let { h ->
                (h.getChildAt(h.childCount - 1) as? TextView)?.currentTextColor
            } ?: codeView.currentTextColor
        val mutedColor =
            header?.let { h ->
                (h.getChildAt(0) as? TextView)?.currentTextColor
            } ?: ((fgColor and 0x00FFFFFF) or (0x99 shl 24))

        var zoomBadge: TextView? = null

        fun updateZoomBadge() {
            val badge = zoomBadge ?: return
            val zoomed = abs(currentSp - baseSp) > ZOOM_BADGE_THRESHOLD_SP
            badge.visibility = if (zoomed) View.VISIBLE else View.GONE
            if (zoomed) badge.text = formatZoomPercent(currentSp, baseSp)
        }

        fun applyTextSize(newSp: Float) {
            currentSp = newSp
            lastTextSizeSp = newSp
            codeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, newSp)
            updateZoomBadge()
        }

        fun applyWrapWidth() {
            if (!wrapped) return
            val targetWidth = hScrollView.width.takeIf { it > 0 } ?: card?.width ?: 0
            if (targetWidth > 0 && codeView.maxWidth != targetWidth) {
                codeView.setHorizontallyScrolling(false)
                codeView.maxWidth = targetWidth
                codeView.requestLayout()
            }
        }

        hScrollView.addOnLayoutChangeListener { _, left, _, right, _, oldLeft, _, oldRight, _ ->
            if (wrapped && (right - left) != (oldRight - oldLeft)) {
                applyWrapWidth()
            }
        }

        if (header != null && header.childCount >= 1) {
            val insertIndex = (header.childCount - 1).coerceAtLeast(1)

            val badge =
                TextView(dialog.context).apply {
                    textSize = 12f
                    typeface = Typeface.MONOSPACE
                    setTextColor(mutedColor)
                    setPadding(px(8), px(8), px(8), px(8))
                    visibility = View.GONE
                    setOnClickListener {
                        applyTextSize(baseSp)
                    }
                }
            zoomBadge = badge

            val wrapButton =
                TextView(dialog.context).apply {
                    text = "Wrap"
                    textSize = 13f
                    setTextColor(mutedColor)
                    setPadding(px(10), px(8), px(10), px(8))
                    setOnClickListener {
                        wrapped = !wrapped
                        if (wrapped) {
                            setTextColor(fgColor)
                            setTypeface(null, Typeface.BOLD)
                            hScrollView.scrollTo(0, 0)
                            applyWrapWidth()
                        } else {
                            setTextColor(mutedColor)
                            setTypeface(null, Typeface.NORMAL)
                            codeView.maxWidth = Int.MAX_VALUE
                            codeView.requestLayout()
                        }
                    }
                }

            header.addView(badge, insertIndex)
            header.addView(wrapButton, insertIndex + 1)
        }

        if (abs(currentSp - baseSp) > ZOOM_STEP_EPSILON_SP) {
            codeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, currentSp)
        }
        updateZoomBadge()

        val scaleDetector =
            ScaleGestureDetector(
                dialog.context,
                object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
                    override fun onScale(detector: ScaleGestureDetector): Boolean {
                        val nextSp = computeZoomedSp(currentSp, detector.scaleFactor)
                        if (abs(nextSp - currentSp) < ZOOM_STEP_EPSILON_SP) return false

                        val ratio = nextSp / currentSp
                        val oldScrollX = hScrollView.scrollX
                        val oldScrollY = scrollView.scrollY

                        val hLoc = IntArray(2)
                        val vLoc = IntArray(2)
                        hScrollView.getLocationInWindow(hLoc)
                        scrollView.getLocationInWindow(vLoc)

                        val focusX = (detector.focusX - hLoc[0]).coerceAtLeast(0f)
                        val focusY = (detector.focusY - vLoc[1]).coerceAtLeast(0f)
                        val targetX =
                            if (wrapped) {
                                0
                            } else {
                                computeZoomScrollOffset(
                                    oldScrollX,
                                    focusX,
                                    codeView.paddingLeft,
                                    ratio,
                                )
                            }
                        val targetY =
                            computeZoomScrollOffset(
                                oldScrollY,
                                focusY,
                                codeView.paddingTop,
                                ratio,
                            )

                        applyTextSize(nextSp)
                        scrollView.post {
                            if (!wrapped) hScrollView.scrollTo(targetX, 0)
                            scrollView.scrollTo(0, targetY)
                        }
                        return true
                    }
                },
            ).apply {
                // Keep 1-finger double-tap word selection working inside the selectable TextView.
                isQuickScaleEnabled = false
                isStylusScaleEnabled = false
            }

        val originalCallback = window.callback ?: return
        val touchTarget: View = card ?: scrollView
        var pinching = false

        val wrappedCallback =
            Proxy.newProxyInstance(
                Window.Callback::class.java.classLoader,
                arrayOf(Window.Callback::class.java),
            ) { _, method, args ->
                if (method.name == "dispatchTouchEvent") {
                    val event = args?.firstOrNull() as? MotionEvent
                    if (event != null) {
                        val actionMasked = event.actionMasked
                        if (!pinching && event.pointerCount >= 2 && isInsideView(touchTarget, event)) {
                            pinching = true
                            val cancel = MotionEvent.obtain(event)
                            cancel.action = MotionEvent.ACTION_CANCEL
                            try {
                                originalCallback.dispatchTouchEvent(cancel)
                            } finally {
                                cancel.recycle()
                            }
                        }

                        scaleDetector.onTouchEvent(event)

                        if (pinching) {
                            if (
                                actionMasked == MotionEvent.ACTION_UP ||
                                actionMasked == MotionEvent.ACTION_CANCEL
                            ) {
                                pinching = false
                            }
                            return@newProxyInstance true
                        }
                    }
                }

                try {
                    method.invoke(originalCallback, *(args ?: emptyArray()))
                } catch (e: InvocationTargetException) {
                    throw e.targetException
                }
            } as Window.Callback

        window.callback = wrappedCallback
    }

    private fun isInsideView(
        view: View,
        event: MotionEvent,
    ): Boolean {
        val loc = IntArray(2)
        view.getLocationInWindow(loc)
        val x = event.x
        val y = event.y
        return x >= loc[0] &&
            x <= loc[0] + view.width &&
            y >= loc[1] &&
            y <= loc[1] + view.height
    }

    private inline fun <reified T : View> findFirst(root: View): T? = findFirstOfType(root, T::class.java)

    private fun <T : View> findFirstOfType(
        root: View,
        type: Class<T>,
    ): T? {
        if (type.isInstance(root)) return type.cast(root)
        if (root !is ViewGroup) return null
        for (i in 0 until root.childCount) {
            findFirstOfType(root.getChildAt(i), type)?.let { return it }
        }
        return null
    }
}
