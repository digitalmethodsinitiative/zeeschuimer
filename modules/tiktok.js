export const MODULE_NAME = 'TikTok (posts)';
export const DOMAIN = 'tiktok.com';

/**
 * Whether to collect the posts in the "You may like" panel
 *
 * Pages for a single post (/@user/video/... and /@user/photo/...) show a
 * "You may like" panel of recommended posts next to the post, loaded from
 * /api/related/item_list/. These are recommendations around a post the user
 * opened, not posts the user browsed to, so they are not collected.
 *
 * Kept as a named switch so it can become a user setting if a use for these
 * posts comes up.
 */
const COLLECT_YOU_MAY_LIKE = false;

export function capture(response, source_platform_url, source_url) {
    let domain = source_platform_url.split("/")[2].toLowerCase().replace(/^www\./, '');
    if (domain !== 'tiktok.com') {
        return [];
    }

    /**
     * Some data is embedded in the page rather than loaded asynchronously.
     * This here extracts it!
     */
    let embedded_sigil_start = /(window\['SIGI_STATE']\s*=\s*|<script id="SIGI_STATE" type="application\/json">)/mg;
    let embedded_sigil_end = /(;\s*window\['SIGI_RETRY']\s*=\s*|<\/script>)/mg;
    let data;
    let from_embed = false;
    if(embedded_sigil_start.test(response)) {
        response = response.split(embedded_sigil_start)[2];
        if(!embedded_sigil_end.test(response)) {
            return [];
        }
        response = response.split(embedded_sigil_end)[0];
        from_embed = true;
    }

    // NEW: detect JSON embedded in HTML via <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">
    if (!from_embed && typeof response === 'string' && response.indexOf('<script') >= 0) {
        const udrMatch = response.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
        if (udrMatch && udrMatch[1]) {
            try {
                const ud = JSON.parse(udrMatch[1]);
                const scope = ud && ud.__DEFAULT_SCOPE__;
                const updatedItems = scope && scope["webapp.updated-items"];
                if (Array.isArray(updatedItems)) {
                    // Return items from the new payload, excluding live items
                    return updatedItems.filter(x => !x?.liveRoomInfo);
                }
                // video pages embed their post here
                const singleItem = single_item(scope && scope["webapp.video-detail"]);
                if (singleItem.length) {
                    return singleItem;
                }
            } catch (e) {
                // fall through to other strategies
            }
        }
    }

    if(!response) {
        return [];
    }

    try {
        data = JSON.parse(response);
    } catch (SyntaxError) {
        return [];
    }

    // TikTok preloads some data (for example on hover over a link)
    // https://www.tiktok.com/api/preload/item_list/ returns itemList array with full items that may not be reloaded if the user visits the link
    const from_preload = (typeof source_url === 'string') && (source_url.indexOf('/api/preload/') >= 0);
    if (from_preload) {
        // We could updated add an attribute to the items to indicate they are from preload, but we should encourage a full reload anyway
        // So we just ignore these items for now
        return [];
    }

    // Many pages also prefetch the first screen of the Explore page:
    // /api/prefetch/explore/item_list/ returns about 20 posts that are shown
    // only if the user then goes to Explore without reloading. Otherwise
    // nobody sees them. They are ignored, like preloaded posts: a reloaded
    // Explore page requests its own list (/api/explore/item_list/), which is
    // collected.
    const from_prefetch = (typeof source_url === 'string') && (source_url.indexOf('/api/prefetch/') >= 0);
    if (from_prefetch) {
        return [];
    }

    // "You may like" panel next to a single post; see COLLECT_YOU_MAY_LIKE
    const from_you_may_like = (typeof source_url === 'string') && (source_url.indexOf('/api/related/item_list/') >= 0);
    if (from_you_may_like && !COLLECT_YOU_MAY_LIKE) {
        return [];
    }

    if("ItemModule" in data) {
        let r = Object.values(data["ItemModule"]);
        return r.filter(x => !x.hasOwnProperty('liveRoomInfo'));
    } else if ("itemList" in data) {
        return data["itemList"].filter(x => !x.hasOwnProperty('liveRoomInfo'));
    } else if ("item_list" in data) {
        return data["item_list"].filter(x => !x.hasOwnProperty('liveRoomInfo'));
    } else if ("itemInfo" in data) {
        // a single post from /api/item/detail/, which is how photo pages
        // (/@user/photo/...) load their post instead of embedding it
        return single_item(data);
    } else if ("data" in data) {
        // search results "top results" (i.e. not the video tab)
        let r = Object.values(data["data"]);
        let useable_items = [];
        if(r.length === 0) {
            return [];
        }
        let items = r.filter(x => x.hasOwnProperty('item') && x.hasOwnProperty('type')).map(x => x["item"]);
        let known_fields = ["id", "desc", "createTime", "music"];
        let bad_fields = ["liveRoomInfo"]; // if these are present, skip the post, e.g. for live streams
        for(let i in items) {
            let item = items[i];
            let item_ok = true;
            for (let j in known_fields) {
                if (!item.hasOwnProperty(known_fields[j])) {
                    item_ok = false;
                }
            }
            for (let j in bad_fields) {
                if (item.hasOwnProperty(bad_fields[j])) {
                    item_ok = false;
                }
            }
            if(item_ok) {
                useable_items.push(item);
            }
        }
        return useable_items;
    } else {
        return [];
    }
}

/**
 * Get the post from a single-post container: `{itemInfo: {itemStruct: {...}}}`
 *
 * Both the embedded `webapp.video-detail` data and /api/item/detail/ have this
 * shape. A post is accepted if it has an ID and is not a live stream.
 *
 * @param container  Object that may hold `itemInfo.itemStruct`
 * @returns {Array}  The post in a list, or an empty list
 */
function single_item(container) {
    const item = container?.itemInfo?.itemStruct;
    if (item && typeof item === 'object' && item.id && !item.hasOwnProperty('liveRoomInfo')) {
        return [item];
    }
    return [];
}

// === auto-generated by 4cat map_item sync — BLOCK REPLACED AUTOMATICALLY ===
// (regenerated from datasources/tiktok/search_tiktok.py)
export function map_item(item) {
    // Zeeschuimer metadata
    const metadata = py_get(item, '__import_meta', {});

    // Challenges titles
    const challenges = (py_get(item, 'challenges', [])).map(ch => ch.title);

    // Hashtags from textExtra
    const hashtags = (py_get(item, 'textExtra', [])).filter(extra => 'hashtagName' in extra && extra.hashtagName).map(extra => extra.hashtagName);

    // Diversification labels
    const divLabelsRaw = py_get(item, 'diversificationLabels');
    const diversification_labels = Array.isArray(divLabelsRaw) ? divLabelsRaw.join(',') : '';

    // Author handling (API response vs embedded JSON)
    let user_nickname = '';
    let user_fullname = '';
    let user_thumbnail = '';
    const authorField = py_get(item, 'author');
    if (authorField && typeof authorField === 'object' && !Array.isArray(authorField)) {
        user_nickname = py_get(authorField, 'uniqueId', '');
        user_fullname = py_get(authorField, 'nickname', '');
        user_thumbnail = py_get(authorField, 'avatarThumb', '');
    } else if (py_truthy(authorField)) {
        user_nickname = authorField;
        user_fullname = py_get(item, 'nickname', '');
        user_thumbnail = '';
    }

    // Thumbnail selection – pick highest‑resolution non‑expired URL
    const thumbnail_options = [];
    const video = py_get(item, 'video', {});
    if (Array.isArray(video.shareCover) && video.shareCover.length) {
        // the last one, read rather than pop()ped so the stored item stays as it is
        thumbnail_options.push(video.shareCover[video.shareCover.length - 1]);
    }
    if (video.cover) {
        thumbnail_options.push(video.cover);
    }
    const now = Math.floor(Date.now() / 1000);
    function expiresAt(url) {
        try {
            const u = new URL(url);
            const params = new URLSearchParams(u.search);
            const val = params.get('x-expires');
            return val ? parseInt(val, 10) : now;
        } catch (e) {
            return now;
        }
    }
    const thumbnail_url = (thumbnail_options.filter(url => expiresAt(url) >= now).pop()) || '';

    // AI labels handling
    const aigc_label_type = convert_to_int(py_get(item, 'aigcLabelType'), py_get(item, 'aigcLabelType', ''));
    const moderation_aigc_label_type = convert_to_int(py_get(item, 'moderationAigcLabelType'), py_get(item, 'moderationAigcLabelType', ''));
    let ai_label = '';
    if (aigc_label_type === 1) {
        ai_label = 'Creator labeled as AI-generated';
    } else if (aigc_label_type === 2 || moderation_aigc_label_type === 1) {
        ai_label = 'Contains AI-generated media';
    }

    // Assemble mapped item
    return new MappedItem({
        collected_from_url: metadata.source_platform_url ? readable_url(metadata.source_platform_url) : '',
        id: item.id,
        thread_id: item.id,
        author: user_nickname,
        author_full: user_fullname,
        author_followers: py_get(py_get(item, 'authorStats', {}), 'followerCount', ''),
        author_likes: py_get(py_get(item, 'authorStats', {}), 'diggCount', ''),
        author_videos: py_get(py_get(item, 'authorStats', {}), 'videoCount', ''),
        author_avatar: user_thumbnail,
        body: item.desc,
        stickers: (py_get(item, 'stickersOnItem', [])).map(s => (s.stickerText || []).join(' ')).join('\n'),
        timestamp: formatUtcTimestamp(parseInt(item.createTime, 10)),
        unix_timestamp: parseInt(item.createTime, 10),
        is_image_post: py_truthy(py_get(item, 'imagePost')) ? 'yes' : 'no',
        is_duet: (function() {
            const duetInfo = py_get(item, 'duetInfo', {});
            return (py_truthy(duetInfo) && py_get(duetInfo, 'duetFromId') !== '0') ? 'yes' : 'no';
        })(),
        is_ad: py_get(item, 'isAd', false) ? 'yes' : 'no',
        is_paid_partnership: py_get(item, 'adAuthorization') ? 'yes' : 'no',
        is_sensitive: py_get(item, 'maskType') === 3 ? 'yes' : 'no',
        is_photosensitive: py_get(item, 'maskType') === 4 ? 'yes' : 'no',
        ai_label: ai_label,
        aigc_label_type: aigc_label_type,
        moderation_aigc_label_type: moderation_aigc_label_type,
        music_name: py_truthy(py_get(item, 'music')) ? py_get(item.music, 'title') : new MissingMappedField(''),
        music_id: py_truthy(py_get(item, 'music')) ? py_get(item.music, 'id') : new MissingMappedField(''),
        music_url: py_truthy(py_get(item, 'music')) ? py_get(item.music, 'playUrl', '') : new MissingMappedField(''),
        music_thumbnail: py_truthy(py_get(item, 'music')) ? py_get(item.music, 'coverLarge', '') : new MissingMappedField(''),
        music_author: py_truthy(py_get(item, 'music')) ? py_get(item.music, 'authorName', '') : new MissingMappedField(''),
        video_url: py_get(video, 'downloadAddr', ''),
        tiktok_url: `https://www.tiktok.com/@${user_nickname}/video/${item.id}`,
        thumbnail_url: thumbnail_url,
        likes: py_get(py_get(item, 'stats', {}), 'diggCount'),
        comments: py_get(py_get(item, 'stats', {}), 'commentCount'),
        shares: py_get(py_get(item, 'stats', {}), 'shareCount'),
        plays: py_get(py_get(item, 'stats', {}), 'playCount'),
        hashtags: hashtags.join(','),
        challenges: challenges.join(','),
        diversification_labels: diversification_labels,
        location_created: py_get(item, 'locationCreated', ''),
        effects: (py_get(item, 'effectStickers', [])).map(e => e.name).join(','),
        warning: (py_get(item, 'warnInfo', [])).map(w => w.text).join(',')
    });
}
// === end auto-generated ===
