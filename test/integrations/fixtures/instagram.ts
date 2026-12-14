// Instagram Graph API responses for the #286 tests. Not yet recorded from
// the account itself (that needs the token): shaped after Meta's documented
// responses and the ones varsityclub-web recorded, one of each kind of post.
// Replace with recordings once the token exists.

export const ME = { user_id: '17841400000000001', username: 'bryandebaun' }

export const MEDIA_PAGE = {
    data: [
        {
            id: '18000000000000001',
            caption:
                'Lily found the one sunny spot #dogsofkc #goodgirl #weekend',
            media_type: 'IMAGE',
            media_url:
                'https://scontent.cdninstagram.com/v/t51/image.jpg?oe=AAAA',
            permalink: 'https://www.instagram.com/p/IMAGE1/',
            timestamp: '2026-12-12T18:04:11+0000',
            alt_text: 'A dog asleep in a patch of sunlight on a wood floor',
        },
        {
            id: '18000000000000002',
            caption: 'Fountain season',
            media_type: 'VIDEO',
            media_url:
                'https://scontent.cdninstagram.com/v/t50/clip.mp4?oe=AAAA',
            thumbnail_url:
                'https://scontent.cdninstagram.com/v/t51/poster.jpg?oe=AAAA',
            permalink: 'https://www.instagram.com/reel/VIDEO1/',
            timestamp: '2026-12-10T01:30:00+0000',
        },
        {
            id: '18000000000000003',
            media_type: 'REELS',
            media_url:
                'https://scontent.cdninstagram.com/v/t50/reel.mp4?oe=AAAA',
            thumbnail_url:
                'https://scontent.cdninstagram.com/v/t51/reel.jpg?oe=AAAA',
            permalink: 'https://www.instagram.com/reel/REEL1/',
            timestamp: '2026-12-08T22:15:42+0000',
        },
        {
            id: '18000000000000004',
            caption: 'Three from the weekend',
            media_type: 'CAROUSEL_ALBUM',
            media_url: 'https://scontent.cdninstagram.com/v/t51/c1.jpg?oe=AAAA',
            permalink: 'https://www.instagram.com/p/CAROUSEL1/',
            timestamp: '2026-12-06T15:00:00+0000',
            alt_text: '',
            children: {
                data: [
                    {
                        media_type: 'VIDEO',
                        media_url:
                            'https://scontent.cdninstagram.com/v/t50/c0.mp4',
                        id: '18000000000000041',
                    },
                    {
                        media_type: 'IMAGE',
                        media_url:
                            'https://scontent.cdninstagram.com/v/t51/c1.jpg?oe=AAAA',
                        id: '18000000000000042',
                    },
                    {
                        media_type: 'IMAGE',
                        media_url:
                            'https://scontent.cdninstagram.com/v/t51/c2.jpg?oe=AAAA',
                        id: '18000000000000043',
                    },
                ],
            },
        },
        {
            id: '18000000000000005',
            caption: 'Video only',
            media_type: 'CAROUSEL_ALBUM',
            permalink: 'https://www.instagram.com/p/CAROUSEL2/',
            timestamp: '2026-12-01T12:00:00+0000',
            children: {
                data: [
                    {
                        media_type: 'VIDEO',
                        media_url:
                            'https://scontent.cdninstagram.com/v/t50/v.mp4',
                        id: '18000000000000051',
                    },
                ],
            },
        },
    ],
    paging: {
        cursors: { before: 'QVFIUk', after: 'QVFIUl' },
        next: 'https://graph.instagram.com/v26.0/17841400000000001/media?after=QVFIUl',
    },
}

export const REFRESHED = {
    access_token: 'IGAA-refreshed',
    token_type: 'bearer',
    expires_in: 5183944,
}

export const TOKEN_REJECTED = {
    error: {
        message: 'Error validating access token: Session has expired.',
        type: 'OAuthException',
        code: 190,
        error_subcode: 463,
        fbtrace_id: 'A1b2C3d4E5f',
    },
}

export const RATE_LIMITED = {
    error: {
        message: 'Application request limit reached',
        type: 'OAuthException',
        code: 4,
        fbtrace_id: 'A1b2C3d4E5g',
    },
}

/** A fetch that answers by path, and records what was asked. */
export function graphFetch(
    routes: Record<string, { status?: number; body: unknown } | Error>,
) {
    const calls: URL[] = []
    const fetch = (async (input: string | URL) => {
        const url = new URL(String(input))
        calls.push(url)
        const route = routes[url.pathname]
        if (!route) throw new Error(`no fixture for ${url.pathname}`)
        if (route instanceof Error) throw route
        return new Response(JSON.stringify(route.body), {
            status: route.status ?? 200,
            headers: { 'Content-Type': 'application/json' },
        })
    }) as typeof globalThis.fetch
    return { fetch, calls }
}
