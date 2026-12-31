import { describe, expect, it } from 'bun:test'
import {
	computeShouldMention,
	DefaultSettings,
	parseIdList,
} from '../plugins/no-reply-mention/js/logic'

describe('NoReplyMention', () => {
	it('parses comma, space, and newline separated IDs', () => {
		expect([...parseIdList(' 111, 222\n333,, 444 ')]).toEqual([
			'111',
			'222',
			'333',
			'444',
		])
	})

	it('disables reply mentions by default when no exceptions are set', () => {
		expect(
			computeShouldMention({ authorId: '42' }, DefaultSettings, true),
		).toBe(false)
		expect(
			computeShouldMention({ authorId: '42' }, DefaultSettings, undefined),
		).toBe(false)
	})

	it('pings only listed users and roles in allowlist mode', () => {
		const settings = {
			shouldPingListed: true,
			userList: '100, 200',
			roleList: '900',
		}

		expect(computeShouldMention({ authorId: '100' }, settings, true)).toBe(true)
		expect(
			computeShouldMention(
				{ authorId: '300', authorRoles: ['900'] },
				settings,
				true,
			),
		).toBe(true)
		expect(
			computeShouldMention(
				{ authorId: '300', authorRoles: ['901'] },
				settings,
				true,
			),
		).toBe(false)
	})

	it('suppresses only listed users and roles in blocklist mode', () => {
		const settings = {
			shouldPingListed: false,
			userList: '100',
			roleList: '900',
		}

		expect(computeShouldMention({ authorId: '100' }, settings, true)).toBe(
			false,
		)
		expect(
			computeShouldMention(
				{ authorId: '300', authorRoles: ['900'] },
				settings,
				true,
			),
		).toBe(false)
		expect(
			computeShouldMention(
				{ authorId: '300', authorRoles: ['901'] },
				settings,
				true,
			),
		).toBe(true)
	})

	it('never enables mentions when Discord already set shouldMention to false', () => {
		const settings = {
			shouldPingListed: true,
			userList: '100',
			roleList: '',
		}

		expect(computeShouldMention({ authorId: '100' }, settings, false)).toBe(
			false,
		)
	})
})
