import { describe, expect, it } from 'vitest'
import {
    altFor,
    daysLeft,
    expiresSoon,
    type IgMedia,
    imageUrlsFor,
    refreshDue,
    type StoredToken,
    tidyCaption,
    toPost,
} from '../../src/domain/integrations/instagram'

// The rules for showing a post (#286), ported with their tests from
// varsityclub-web, where each was learned on a real account; then the
// token's life.

const post = (over: Partial<IgMedia>): IgMedia => ({
    id: '17900000000000000',
    media_type: 'IMAGE',
    permalink: 'https://www.instagram.com/p/AAAA/',
    timestamp: '2026-08-04T16:50:08+0000',
    ...over,
})

describe('imageUrlsFor', () => {
    it('takes media_url for a plain photo', () => {
        expect(
            imageUrlsFor(post({ media_url: 'https://cdn/photo.jpg' })),
        ).toEqual(['https://cdn/photo.jpg'])
    })

    it('takes the thumbnail for video, never media_url (an MP4)', () => {
        const video = post({
            media_type: 'VIDEO',
            media_url: 'https://cdn/clip.mp4',
            thumbnail_url: 'https://cdn/poster.jpg',
        })
        expect(imageUrlsFor(video)).toEqual(['https://cdn/poster.jpg'])
    })

    it('treats REELS the same as VIDEO', () => {
        const reel = post({
            media_type: 'REELS',
            media_url: 'https://cdn/clip.mp4',
            thumbnail_url: 'https://cdn/poster.jpg',
        })
        expect(imageUrlsFor(reel)).toEqual(['https://cdn/poster.jpg'])
    })

    it('falls back to media_url when a video has no thumbnail', () => {
        const video = post({
            media_type: 'VIDEO',
            media_url: 'https://cdn/clip.mp4',
        })
        expect(imageUrlsFor(video)).toEqual(['https://cdn/clip.mp4'])
    })

    it('reads every image child of a carousel, in order, skipping video', () => {
        const mixed = post({
            media_type: 'CAROUSEL_ALBUM',
            media_url: 'https://cdn/one.jpg',
            children: {
                data: [
                    { media_type: 'IMAGE', media_url: 'https://cdn/one.jpg' },
                    { media_type: 'VIDEO', media_url: 'https://cdn/clip.mp4' },
                    { media_type: 'IMAGE', media_url: 'https://cdn/two.jpg' },
                ],
            },
        })
        expect(imageUrlsFor(mixed)).toEqual([
            'https://cdn/one.jpg',
            'https://cdn/two.jpg',
        ])
    })

    it('yields nothing for a carousel of only video', () => {
        const allVideo = post({
            media_type: 'CAROUSEL_ALBUM',
            children: {
                data: [
                    { media_type: 'VIDEO', media_url: 'https://cdn/clip.mp4' },
                ],
            },
        })
        expect(imageUrlsFor(allVideo)).toEqual([])
    })

    it('falls back to the parent when a carousel reports no children', () => {
        const odd = post({
            media_type: 'CAROUSEL_ALBUM',
            media_url: 'https://cdn/one.jpg',
        })
        expect(imageUrlsFor(odd)).toEqual(['https://cdn/one.jpg'])
    })

    it('yields nothing when there is no url at all', () => {
        expect(imageUrlsFor(post({}))).toEqual([])
    })
})

describe('tidyCaption', () => {
    it('strips a trailing block of hashtags', () => {
        expect(tidyCaption('Walk day #dogsofkc #goodgirl #weekend')).toBe(
            'Walk day',
        )
    })

    it('strips a block spread over its own lines', () => {
        expect(tidyCaption('Walk day\n\n#dogsofkc\n#goodgirl')).toBe('Walk day')
    })

    it('keeps a single trailing hashtag, usually part of the sentence', () => {
        expect(tidyCaption('Out with #lily')).toBe('Out with #lily')
    })

    it('never touches hashtags mid-sentence', () => {
        expect(tidyCaption('The #kc fountains are back on')).toBe(
            'The #kc fountains are back on',
        )
    })

    it('empties a caption that is nothing but hashtags', () => {
        expect(tidyCaption('#dogsofkc #goodgirl #weekend')).toBe('')
    })

    it('preserves emoji and internal line breaks', () => {
        expect(tidyCaption('👉👈\nsee you there')).toBe('👉👈\nsee you there')
    })

    it('treats a missing caption as empty', () => {
        expect(tidyCaption(null)).toBe('')
        expect(tidyCaption(undefined)).toBe('')
        expect(tidyCaption('   ')).toBe('')
    })
})

describe('altFor', () => {
    it("uses Instagram's own alt text", () => {
        expect(altFor('A dog on a porch')).toBe('A dog on a porch')
    })

    it('is empty when there is none, never the caption', () => {
        expect(altFor(null)).toBe('')
        expect(altFor(undefined)).toBe('')
        expect(altFor('  ')).toBe('')
    })
})

describe('toPost', () => {
    it('publishes the first image, tidy caption, alt and a UTC time', () => {
        expect(
            toPost(
                post({
                    media_url: 'https://cdn/photo.jpg',
                    caption: 'Walk day #dogsofkc #goodgirl',
                    alt_text: 'A dog on a porch',
                }),
            ),
        ).toEqual({
            id: '17900000000000000',
            permalink: 'https://www.instagram.com/p/AAAA/',
            mediaType: 'IMAGE',
            imageUrl: 'https://cdn/photo.jpg',
            alt: 'A dog on a porch',
            caption: 'Walk day',
            takenAt: '2026-08-04T16:50:08.000Z',
        })
    })

    it('reads an offset timestamp into UTC', () => {
        expect(
            toPost(
                post({
                    media_url: 'https://cdn/a.jpg',
                    timestamp: '2026-08-04T11:50:08-0500',
                }),
            )?.takenAt,
        ).toBe('2026-08-04T16:50:08.000Z')
    })

    it('leaves out a post with no still image', () => {
        expect(
            toPost(
                post({ media_type: 'CAROUSEL_ALBUM', children: { data: [] } }),
            ),
        ).toBeNull()
    })

    it('gives a missing caption and alt as empty', () => {
        const p = toPost(post({ media_url: 'https://cdn/a.jpg' }))
        expect(p).toMatchObject({ caption: '', alt: '' })
    })
})

describe('the token', () => {
    const DAY = 24 * 60 * 60 * 1000
    const t0 = new Date('2026-12-01T00:00:00.000Z')
    const at = (days: number) => new Date(t0.getTime() + days * DAY)
    const token = (over: Partial<StoredToken> = {}): StoredToken => ({
        provider: 'instagram',
        accessToken: 'tok',
        seedHash: 'h',
        obtainedAt: t0,
        expiresAt: at(60),
        refreshedAt: null,
        ...over,
    })

    it('is first refreshed as soon as Instagram allows: a day after adoption', () => {
        expect(refreshDue(token(), at(0.99))).toBe(false)
        expect(refreshDue(token(), at(1))).toBe(true)
    })

    it('then weekly', () => {
        const refreshed = token({ refreshedAt: t0 })
        expect(refreshDue(refreshed, at(6.9))).toBe(false)
        expect(refreshDue(refreshed, at(7))).toBe(true)
    })

    it('counts whole days left, and warns under a week', () => {
        expect(daysLeft(token(), at(10))).toBe(50)
        expect(expiresSoon(token(), at(53))).toBe(false)
        expect(expiresSoon(token(), at(53.5))).toBe(true)
        expect(daysLeft(token(), at(61))).toBe(-1)
    })
})
