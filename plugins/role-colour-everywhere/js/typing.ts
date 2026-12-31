import { cloneElement, createElement, isValidElement } from 'react'
import type { ReactElement, ReactNode } from 'react'

export type SyncComponent<P> = (props: P) => ReactNode

export interface ElementProps {
	children?: ReactNode
	style?: unknown
	text?: unknown
	typingUserIds?: unknown
	config?: unknown
	username?: unknown
	[key: string]: unknown
}

function appendTextColour(element: ReactElement<ElementProps>, colour: string) {
	return cloneElement(element, {
		style: [element.props?.style, { color: colour }],
	})
}

/**
 * Paints a typing `<Text>` element's user name spans with their role colours.
 * Works both for Discord's stock `TypingIndicator` and for `palmdevs.better-typing-indicators`.
 */
export function paintTypingTextElement(
	element: ReactElement<ElementProps>,
	userColours: ReadonlyArray<string | null>,
	nameColours: ReadonlyMap<string, string>,
): ReactElement<ElementProps> {
	const children = element.props?.children
	if (Array.isArray(children)) {
		let userIndex = 0
		let changed = false
		const next = children.map(child => {
			if (!isValidElement<ElementProps>(child)) return child
			const colour =
				userColours[userIndex++] ??
				(typeof child.props?.children === 'string'
					? nameColours.get(child.props.children)
					: undefined)
			if (!colour) return child
			changed = true
			return appendTextColour(child, colour)
		})
		return changed ? cloneElement(element, undefined, ...next) : element
	}

	if (typeof children === 'string') {
		const colour = nameColours.get(children)
		if (colour) return appendTextColour(element, colour)
	}

	return element
}

function isBetterTypingText(
	element: ReactElement<ElementProps>,
): element is ReactElement<
	ElementProps & { text: ReactElement<ElementProps> }
> {
	return (
		isValidElement<ElementProps>(element.props?.text) &&
		Array.isArray(element.props?.typingUserIds)
	)
}

function isCustomTypingDisplay(element: ReactElement<ElementProps>): boolean {
	return (
		'config' in (element.props ?? {}) &&
		'username' in (element.props ?? {}) &&
		typeof element.type === 'function'
	)
}

export function paintTypingTree(
	node: ReactNode,
	userColours: ReadonlyArray<string | null>,
	nameColours: ReadonlyMap<string, string>,
	wrapCustom: (
		component: SyncComponent<ElementProps>,
		userColours: ReadonlyArray<string | null>,
		nameColours: ReadonlyMap<string, string>,
	) => SyncComponent<ElementProps>,
	textType: unknown,
	depth = 0,
): ReactNode {
	if (depth > 20 || node == null || typeof node !== 'object') return node
	if (Array.isArray(node)) {
		let changed = false
		const next = node.map(child => {
			const updated = paintTypingTree(
				child,
				userColours,
				nameColours,
				wrapCustom,
				textType,
				depth + 1,
			)
			if (updated !== child) changed = true
			return updated
		})
		return changed ? next : node
	}

	if (!isValidElement<ElementProps>(node)) return node

	// Interoperate with `palmdevs.better-typing-indicators` when it ran before us.
	if (isBetterTypingText(node)) {
		const painted = paintTypingTextElement(
			node.props.text,
			userColours,
			nameColours,
		)
		return painted === node.props.text
			? node
			: cloneElement(node, { text: painted })
	}

	if (isCustomTypingDisplay(node)) {
		const Wrapped = wrapCustom(
			node.type as SyncComponent<ElementProps>,
			userColours,
			nameColours,
		)
		return createElement(Wrapped, { ...node.props, key: node.key })
	}

	if (node.type === textType) {
		return paintTypingTextElement(node, userColours, nameColours)
	}

	const children = node.props?.children
	if (children == null || typeof children !== 'object') return node
	const next = paintTypingTree(
		children,
		userColours,
		nameColours,
		wrapCustom,
		textType,
		depth + 1,
	)
	return next === children ? node : cloneElement(node, { children: next })
}
