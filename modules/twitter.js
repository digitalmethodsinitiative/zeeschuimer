export const MODULE_NAME = 'X/Twitter';
export const DOMAIN = 'x.com';
export const MODULE_ID = 'twitter.com';

/**
 * API endpoints that carry posts.
 *
 * Matched as substrings of the request URL. For GraphQL those look like
 * `/i/api/graphql/<queryId>/<OperationName>?variables=...`, so the operation
 * name is what we key on. The query ID appears to change on every deploy.
 *
 * X renames and splits these as it reworks the UI. 
 * 2026: the single profile timeline was split into one operation per tab and
 * the Posts tab moved to `UserOriginalsTimeline`.
 * 2026: search results get a new timeline, and are partially embedded in the
 * result page HTML
 */
const POST_BEARING_ENDPOINTS = [
    'adaptive.json',             // legacy REST timeline
    'HomeTimeline',              // home, "For you" tab
    'HomeLatestTimeline',        // home, "Following" tab
    'ListLatestTweetsTimeline',  // list timeline
    'SearchTimeline',            // search results (all products: top/latest/media)
    'SearchByRawQuery',          // new search results? (Search)
    'genericTimelineQuery',      // new other types of results? (Explore)
    'ListTimeline',              // new other other types of results? (Lists)
    'TweetDetail',               // a single post and its conversation
    'UserTweets',                // also matches UserTweetsAndReplies (the "All" tab)
    'UserOriginalsTimeline',     // profile, "Posts" tab
    'UserRepliesTimeline',       // profile, "Replies" tab
    'UserRepostsTimeline',       // profile, "Reposts" tab
    'UserPhotoTimeline',         // profile, "Media"/"Photos" tab
    'UserVideoTimeline',         // profile, "Media"/"Videos" tab
    'ExplorePage',               // explore landing page, which does render posts
    'Likes',                     // profile, "Likes" tab (own likes only; other
                                 // users' likes are no longer viewable)
];

export function capture(response, source_platform_url, source_url) {
    // source_platform_url is the tab's URL
    let domain = (source_platform_url || '').split("/")[2];
    if (!domain) {
        return [];
    }
    domain = domain.toLowerCase().replace(/^www\./, '');
    let tweets = [];
    let datas = [];

    if (
        !["x.com", "api.x.com"].includes(domain)
        || !POST_BEARING_ENDPOINTS.some(endpoint => source_url.indexOf(endpoint) >= 0)
    ) {
        //extract from html?
        //get script blocks
        const dom = new DOMParser().parseFromString(response, 'text/html');
        const script_blocks = dom.querySelectorAll('script[nonce]')

        if (!script_blocks) {
            return [];
        }

        const eligible_blocks = Array.from(script_blocks).map(x => x.innerText);
        if (eligible_blocks.length === 0) {
            return [];
        }

        // this is *javacript*, from which we next extract the jsons
        // this is a bit fragile... but serviceable, and eval() is difficult
        for(const block of eligible_blocks) {
            let embedded_jsons = block.split('value:');
            for (let embedded_json of embedded_jsons) {
                embedded_json = embedded_json.split('"}}').slice(0, -1).join('"}}');
                embedded_json = embedded_json + '"';

                try {
                    const embedded_data = JSON.parse(JSON.parse(embedded_json));
                    datas.push(embedded_data);
                } catch (e) {
                }
            }
        }
    } else {
        // assume this is just JSON, else ignore
        try {
            datas = [JSON.parse(response)];
        } catch (e) {
            return [];
        }
    }

    // find 'entries' in the API response
    // Twitter JSON objects are RPC-like objects that are interpreted
    // One of the 'instructions' is to add entries to the timeline,
    // this is what we are interested in because what is added to the
    // timeline are the tweets!
    // So find those instructions in the object, and reconstruct the tweets from there
    return traverse_data(datas, function (item, property) {
        // twitter helpfully tells us if a given object is a tweet
        let property_type = '';
        if (item.hasOwnProperty('display_type')) {
            property_type = item['display_type'];
        } else if(item.hasOwnProperty('tweetDisplayType')) {
            property_type = item['tweetDisplayType'];
        }

        if (['Tweet'].includes(property_type)) {
            let tweet = item['tweet_results']['result'];
            if(tweet.hasOwnProperty('tweet')) {
                // happens if there are constraints such as 'only some accounts can reply'
                // pass that info on to the tweet object and return that instead
                if(tweet.hasOwnProperty('limited_action_results')) {
                    tweet['tweet']['limited_action_results'] = tweet['limited_action_results'];
                }
                tweet = tweet['tweet'];
            }
            const promotion_status = item.hasOwnProperty('promotedMetadata'); // todo
            return {...tweet, is_promoted: promotion_status, id: tweet['rest_id']}
        }
    });
}

// === auto-generated by 4cat map_item sync — BLOCK REPLACED AUTOMATICALLY ===
// (regenerated from datasources/twitter-import/search_twitter.py)
function map_item_modern(tweet) {
    // Resolve author information
    const userResult = (tweet.core && tweet.core.user_results && tweet.core.user_results.result) || {};
    const author = map_user(userResult);
    const authorScreenName = author.screen_name || _screen_name_from_media(py_get(tweet, "legacy", {}));
    const authorFullname = author.fullname;
    const authorAvatarUrl = author.avatar_url;
    const authorBannerUrl = author.banner_url;
    const authorVerified = author.verified;
    const authorFollowers = author.followers;
    const authorFollowing = author.following;
    const authorBio = author.bio;
    const authorLocation = author.location;

    const tweetLink = authorScreenName
        ? `https://x.com/${authorScreenName}/status/${py_get(tweet, "id")}`
        : `https://x.com/i/web/status/${py_get(tweet, "rest_id")}`;

    const createdAtStr = py_get(py_get(tweet, "legacy", {}), "created_at");
    const createdDate = new Date(createdAtStr);
    const unixTimestamp = Math.floor(createdDate.getTime() / 1000);
    const timestamp = formatUtcTimestamp(unixTimestamp);
    let withheld = false;

    let body = get_full_text(tweet);

    const retweetObj = py_get(py_get(tweet, "legacy", {}), "retweeted_status_result");
    let retweetedUser = "";
    if (retweetObj) {
        let rtResult = retweetObj.result;
        if (rtResult && rtResult.tweet) {
            rtResult = rtResult.tweet;
        }
        const rtUserResult = (rtResult && rtResult.core && rtResult.core.user_results && rtResult.core.user_results.result) || {};
        retweetedUser = map_user(rtUserResult).screen_name || _screen_name_from_media(py_get(rtResult, "legacy", {}));
        if (py_get(rtResult, "legacy", {}) && py_get(py_get(rtResult, "legacy", {}), "withheld_scope")) {
            withheld = true;
            body = get_full_text(rtResult);
        } else {
            body = "RT @" + retweetedUser + ": " + get_full_text(rtResult);
        }
    }

    let quoteTweet = py_get(tweet, "quoted_status_result");
    if (quoteTweet && quoteTweet.result && quoteTweet.result.tweet) {
        quoteTweet.result = quoteTweet.result.tweet;
    }
    const quoteWithheld = !!(quoteTweet && quoteTweet.result && quoteTweet.result.tombstone);

    let quoteAuthor = "";
    let quoteBody = "";
    let quoteImages = [];
    let quoteVideos = [];
    if (quoteTweet && !quoteWithheld) {
        const quoteResult = quoteTweet.result;
        const quoteUserResult = (quoteResult && quoteResult.core && quoteResult.core.user_results && quoteResult.core.user_results.result) || {};
        quoteAuthor = map_user(quoteUserResult).screen_name || _screen_name_from_media(py_get(quoteResult, "legacy", {}));
        quoteBody = get_full_text(quoteResult);
        const media = get_media(quoteResult);
        quoteImages = media[0];
        quoteVideos = media[1];
    }

    let quoteTweetId = py_get(py_get(tweet, "legacy", {}), "quoted_status_id_str", "");
    if (!quoteTweetId && quoteTweet && quoteTweet.result) {
        quoteTweetId = py_get(quoteTweet.result, "rest_id", "");
    }
    const isQuoteTweet = Boolean(quoteTweetId || quoteTweet || py_get(py_get(tweet, "legacy", {}), "is_quote_status"));
    if (!quoteAuthor) {
        const permalink = py_get(py_get(py_get(tweet, "legacy", {}), "quoted_status_permalink", {}), "expanded", "");
        quoteAuthor = _screen_name_from_url(permalink);
    }

    const mediaResult = get_media(tweet);
    const images = mediaResult[0];
    const videos = mediaResult[1];
    const entities = get_entities(tweet);

    return {
        "collected_from_url": readable_url(py_get(py_get(tweet, "__import_meta", {}), "source_platform_url", "")),
        "id": py_get(tweet, "rest_id"),
        "thread_id": py_get(py_get(tweet, "legacy", {}), "conversation_id_str"),
        "timestamp": timestamp,
        "unix_timestamp": unixTimestamp,
        "link": tweetLink,
        "body": body,
        "author": authorScreenName,
        "author_fullname": authorFullname,
        "author_id": py_get(py_get(tweet, "legacy", {}), "user_id_str"),
        "author_avatar_url": authorAvatarUrl,
        "author_banner_url": authorBannerUrl,
        "author_followers": authorFollowers,
        "author_following": authorFollowing,
        "author_bio": authorBio,
        "author_location": authorLocation,
        "verified": authorVerified,
        "source": strip_tags(py_get(tweet, "source", "")),
        "language_guess": py_get(py_get(tweet, "legacy", {}), "lang"),
        "possibly_sensitive": (py_get(tweet, "possibly_sensitive", false) || py_get(py_get(tweet, "legacy", {}), "possibly_sensitive", false)) ? "yes" : "no",
        "retweet_count": py_get(py_get(tweet, "legacy", {}), "retweet_count"),
        "reply_count": py_get(py_get(tweet, "legacy", {}), "reply_count"),
        "like_count": py_get(py_get(tweet, "legacy", {}), "favorite_count"),
        "quote_count": py_get(py_get(tweet, "legacy", {}), "quote_count"),
        "impression_count": py_get(py_get(tweet, "views", {}), "count", ""),
        "is_retweet": retweetObj ? "yes" : "no",
        "retweeted_user": retweetedUser,
        "is_quote_tweet": isQuoteTweet ? "yes" : "no",
        "quote_tweet_id": quoteTweetId,
        "quote_author": quoteAuthor,
        "quote_body": quoteBody,
        "quote_images": quoteImages.join(","),
        "quote_videos": quoteVideos.join(","),
        "is_quote_withheld": quoteWithheld ? "yes" : "no",
        "is_reply": String(py_get(py_get(tweet, "legacy", {}), "conversation_id_str")) !== String(py_get(tweet, "rest_id")) ? "yes" : "no",
        "replied_author": py_get(py_get(tweet, "legacy", {}), "in_reply_to_screen_name", ""),
        "is_withheld": withheld ? "yes" : "no",
        "hashtags": (entities.hashtags || []).map(h => h.text).join(","),
        "urls": (entities.urls || []).map(u => u.expanded_url || u.display_url).join(","),
        "images": images.join(","),
        "videos": videos.join(","),
        "mentions": (entities.user_mentions || []).map(m => m.screen_name).join(","),
        "long_lat": py_get(py_get(tweet, "legacy", {}), "place") ? get_centroid(py_get(py_get(py_get(tweet, "legacy", {}), "place", {}), "bounding_box", {}).coordinates) : "",
        "place_name": py_get(py_get(py_get(tweet, "legacy", {}), "place", {}), "full_name", "")
    };
}

function map_item_modern2026(tweet) {
    /**
     * Map item according to the updated Nov 2026 schema.
     *
     * @param {Object} tweet
     * @returns {Object}
     */

    const tweet_id = tweet.rest_id;

    const timestamp = new Date(
        parseInt(tweet.details.created_at_ms, 10)
    );

    const unix_timestamp = Math.floor(timestamp.getTime() / 1000);
    const formattedTimestamp = formatUtcTimestamp(unix_timestamp);

    let quoted_tweet = tweet.quoted_tweet_results ? tweet.quoted_tweet_results.result : {};
    let replied_tweet = tweet.reply_to_results ? tweet.reply_to_results : {};
    let reposted_tweet = tweet.legacy.retweeted_status_results ? tweet.legacy.retweeted_status_results.result : {};

    // This happens if there are restrictions like
    // 'only some accounts can reply'.
    quoted_tweet = quoted_tweet.tweet ?? quoted_tweet;
    replied_tweet = replied_tweet.tweet ?? replied_tweet;
    reposted_tweet = reposted_tweet.tweet ?? reposted_tweet;

    const user_author = tweet.core.user_results.result;
    const user_quoted = quoted_tweet.core?.user_results?.result ?? {};
    const user_replied = replied_tweet ? tweet.reply_to_user_results?.result ?? {} : {};
    const user_reposted = reposted_tweet.core?.user_results?.result ?? {};

    const tweet_media = get_media(tweet);
    const quoted_media = quoted_tweet ? get_media(quoted_tweet) : [[], []];

    return {
        collected_from_url: readable_url(
            tweet.__import_meta?.source_platform_url ?? ""
        ),

        id: tweet_id,
        thread_id: tweet.legacy.conversation_id_str,
        timestamp: formattedTimestamp,
        unix_timestamp: unix_timestamp,
        link: `https://x.com/${user_author.core.screen_name}/status/${tweet_id}`,
        body: tweet.details.full_text,
        is_promoted: tweet.is_promoted ? "yes" : "no",
        author: user_author.core.screen_name,
        author_fullname: user_author.core.name,
        author_id: user_author.rest_id,
        author_avatar_url: user_author.avatar.image_url,
        author_banner_url: "", // Not in data
        author_followers: user_author.relationship_counts.followers,
        author_following: user_author.relationship_counts.following,
        author_bio: user_author.profile_bio.description,
        author_location: user_author.location.location,
        verified: user_author.verification
            ? user_author.verification.verified_type ?? "Blue"
            : "",
        source: "", // Device this was posted with, no longer in the data
        language_guess: tweet.legacy.lang,
        possibly_sensitive: tweet.legacy.possibly_sensitive
            ? "yes"
            : "no",
        retweet_count: tweet.counts.retweet_count,
        reply_count: tweet.counts.reply_count,
        like_count: tweet.counts.favorite_count,
        quote_count: tweet.counts.quote_count,
        impression_count: tweet.views.count,
        is_retweet: reposted_tweet && Object.keys(reposted_tweet).length ? "yes": "no",
        retweeted_user: reposted_tweet.core ? user_reposted.core.screen_name : "",
        is_quote_tweet: quoted_tweet && Object.keys(quoted_tweet).length ? "yes" : "no",
        quote_tweet_id: quoted_tweet.rest_id ?? "",
        quote_author: quoted_tweet ? user_quoted.core?.screen_name ?? "" : "",
        quote_body: quoted_tweet.details?.full_text ?? "",
        quote_images: quoted_media[0].join(","),
        quote_videos: quoted_media[1].join(","),
        is_quote_withheld: "", // TODO: Add / not sure this is still included
        is_reply: String(tweet.legacy.conversation_id_str) !== String(tweet_id) ? "yes" : "no",
        replied_author: replied_tweet ? user_replied.core?.screen_name ?? "" : "",
        is_withheld: "", // TODO: Add / not sure this is still included
        hashtags: (tweet.details.hashtag_entities ?? []).map(h => h.text).join(","),
        urls: (tweet.url_entities ?? [])
            .map(url => url.expanded_url ?? url.display_url ?? url.url).join(","),
        images: tweet_media[0].join(","),
        videos: tweet_media[1].join(","),
        mentions: (tweet.mention_entities ?? []).map(mention => mention.screen_name).join(","),
        long_lat: tweet.place?.bounding_box ? get_centroid(tweet.place.bounding_box.coordinates) : "",
        place_name: tweet.place ? tweet.place.full_name : "",
    };
}

function map_item_legacy(tweet) {
    const createdAtStr = py_get(py_get(tweet, "legacy", {}), "created_at");
    const createdDate = new Date(createdAtStr);
    const unixTimestamp = Math.floor(createdDate.getTime() / 1000);
    const timestamp = formatUtcTimestamp(unixTimestamp);
    const tweetId = py_get(py_get(tweet, "legacy", {}), "id_str");
    let withheld = false;

    const retweetObj = py_get(py_get(tweet, "legacy", {}), "retweeted_status_result");
    if (retweetObj) {
        const rtLegacy = py_get(retweetObj, "result", {});
        if (py_get(py_get(rtLegacy, "legacy", {}), "withheld_status")) {
            withheld = true;
            py_get(tweet, "legacy").full_text = py_get(rtLegacy, "legacy", {}).full_text;
        } else {
            const rtUserScreen = py_get(py_get(py_get(rtLegacy, "core", {}), "user_results", {}), "result", {}).legacy.screen_name;
            const tText = "RT @" + rtUserScreen + " " + py_get(rtLegacy, "legacy", {}).full_text;
            py_get(tweet, "legacy").full_text = tText;
        }
    }

    let quoteTweet = py_get(tweet, "quoted_status_result");
    if (quoteTweet && quoteTweet.result && quoteTweet.result.tweet) {
        quoteTweet.result = quoteTweet.result.tweet;
    }

    let quoteTweetId = py_get(py_get(tweet, "legacy", {}), "quoted_status_id_str", "");
    if (!quoteTweetId && quoteTweet && quoteTweet.result) {
        quoteTweetId = py_get(quoteTweet.result, "rest_id", "");
    }
    const isQuoteTweet = Boolean(quoteTweetId || quoteTweet || py_get(py_get(tweet, "legacy", {}), "is_quote_status"));
    const retweetUser = retweetObj
        ? py_get(py_get(py_get(py_get(retweetObj, "result", {}), "core", {}), "user_results", {}), "result", {})
        : {};
    let quoteAuthor = "";
    if (quoteTweet) {
        const quoteUser = py_get(py_get(py_get(py_get(quoteTweet, "result", {}), "core", {}), "user_results", {}), "result", {});
        quoteAuthor = py_get(py_get(quoteUser, "legacy", {}), "screen_name", "");
    }
    if (!quoteAuthor) {
        const permalink = py_get(py_get(py_get(tweet, "legacy", {}), "quoted_status_permalink", {}), "expanded", "");
        quoteAuthor = _screen_name_from_url(permalink);
    }

    return {
        "collected_from_url": readable_url(py_get(py_get(tweet, "__import_meta", {}), "source_platform_url", "")),
        "id": tweetId,
        "thread_id": py_get(py_get(tweet, "legacy", {}), "conversation_id_str"),
        "timestamp": timestamp,
        "unix_timestamp": unixTimestamp,
        "link": `https://x.com/${py_get(tweet, "user", {}).screen_name}/status/${tweetId}`,
        "body": py_get(py_get(tweet, "legacy", {}), "full_text"),
        "author": py_get(tweet, "user", {}).screen_name,
        "author_fullname": py_get(tweet, "user", {}).name,
        "author_id": py_get(tweet, "user", {}).id_str,
        "author_avatar_url": "",
        "author_banner_url": "",
        "author_followers": py_get(py_get(tweet, "user", {}), "followers_count", ""),
        "author_following": py_get(py_get(tweet, "user", {}), "friends_count", ""),
        "author_bio": py_get(py_get(tweet, "user", {}), "description", ""),
        "author_location": py_get(py_get(tweet, "user", {}), "location", ""),
        "verified": "",
        "source": strip_tags(py_get(py_get(tweet, "legacy", {}), "source", "")),
        "language_guess": py_get(py_get(tweet, "legacy", {}), "lang"),
        "possibly_sensitive": py_get(py_get(tweet, "legacy", {}), "possibly_sensitive") ? "yes" : "no",
        "retweet_count": py_get(py_get(tweet, "legacy", {}), "retweet_count"),
        "reply_count": py_get(py_get(tweet, "legacy", {}), "reply_count"),
        "like_count": py_get(py_get(tweet, "legacy", {}), "favorite_count"),
        "quote_count": py_get(py_get(tweet, "legacy", {}), "quote_count"),
        "impression_count": py_get(py_get(tweet, "ext_views", {}), "count", ""),
        "is_retweet": retweetObj ? "yes" : "no",
        "retweeted_user": retweetObj ? py_get(py_get(retweetUser, "legacy", {}), "screen_name", "") : "",
        "is_quote_tweet": isQuoteTweet ? "yes" : "no",
        "quote_tweet_id": quoteTweetId,
        "quote_author": quoteAuthor,
        "quote_body": "",
        "quote_images": "",
        "quote_videos": "",
        "is_quote_withheld": "",
        "is_reply": String(py_get(py_get(tweet, "legacy", {}), "conversation_id_str")) !== tweetId ? "yes" : "no",
        "replied_author": py_get(py_get(tweet, "legacy", {}), "in_reply_to_screen_name", ""),
        "is_withheld": withheld ? "yes" : "no",
        "hashtags": (py_get(py_get(py_get(tweet, "legacy", {}), "entities", {}), "hashtags", [])).map(h => h.text).join(","),
        "urls": (py_get(py_get(py_get(tweet, "legacy", {}), "entities", {}), "urls", [])).map(u => u.expanded_url || u.display_url).join(","),
        "images": (py_get(py_get(py_get(tweet, "legacy", {}), "extended_entities", {}), "media", []).filter(m => m.type === "photo").map(m => m.media_url_https)).join(","),
        "videos": (py_get(py_get(py_get(tweet, "legacy", {}), "extended_entities", {}), "media", []).filter(m => m.type === "video").map(m => m.video_info.variants[0].url)).join(","),
        "mentions": (py_get(py_get(py_get(tweet, "legacy", {}), "entities", {}), "user_mentions", [])).map(m => m.screen_name).join(","),
        "long_lat": py_get(py_get(tweet, "legacy", {}), "place") ? get_centroid(py_get(py_get(py_get(tweet, "legacy", {}), "place", {}), "bounding_box", {}).coordinates) : "",
        "place_name": py_get(py_get(py_get(tweet, "legacy", {}), "place", {}), "full_name", "")
    };
}

function map_user(userResult) {
    if (typeof userResult !== "object" || userResult === null) {
        userResult = {};
    }
    const core = userResult.core || {};
    const legacy = userResult.legacy || {};
    const avatar = userResult.avatar || {};
    const banner = userResult.banner || {};
    const counts = userResult.relationship_counts || {};
    const profileBio = userResult.profile_bio || {};
    const location = userResult.location || {};

    function first(...values) {
        for (const v of values) {
            if (v !== undefined && v !== null) {
                return v;
            }
        }
        return "";
    }

    return {
        screen_name: core.screen_name || legacy.screen_name || "",
        fullname: core.name || legacy.name || "",
        avatar_url: avatar.image_url || legacy.profile_image_url_https || "",
        banner_url: banner.image_url || legacy.profile_banner_url || "",
        verified: py_get(userResult, "is_blue_verified", ""),
        followers: first(counts.followers, legacy.followers_count),
        following: first(counts.following, legacy.friends_count),
        bio: first(profileBio.description, legacy.description),
        location: first(location.location, legacy.location)
    };
}

function get_note_result(tweet) {
    const note = py_get(tweet, "note_tweet", {});
    return py_get(py_get(note, "note_tweet_results", {}), "result", {});
}

function get_full_text(tweet) {
    const text = py_get(py_get(tweet, "legacy", {}), "full_text", "");
    const noteText = py_get(get_note_result(tweet), "text", "");
    return noteText.length > text.length ? noteText : text;
}

function get_entities(tweet) {
    const entities = py_get(py_get(tweet, "legacy", {}), "entities", {});
    const note = get_note_result(tweet);
    const noteEntities = note.entity_set;
    if (!noteEntities) {
        return entities;
    }
    const legacyFullText = py_get(py_get(tweet, "legacy", {}), "full_text", "");
    const noteText = note.text || "";
    if (noteText.length <= legacyFullText.length) {
        return entities;
    }
    const combined = Object.assign({}, noteEntities);
    if (entities.media) {
        combined.media = entities.media;
    }
    return combined;
}

function get_media(tweet) {
    const images = [];
    const videos = [];
    const legacy = py_get(tweet, "legacy", {});
    const extended = py_get(legacy, "extended_entities", {});
    const entities = py_get(legacy, "entities", {});
    const mediaItems = [];
    if (Array.isArray(extended.media)) {
        mediaItems.push(...extended.media);
    }
    if (Array.isArray(entities.media)) {
        mediaItems.push(...entities.media);
    }
    if (Array.isArray(entities.media_entities2)) {
        mediaItems.push(...entities.media_entities2);
    }
    for (const media of mediaItems) {
        if (!media.media_url_https) continue;
        images.push(media.media_url_https);
        if (media.type !== "video" && media.type !== "animated_gif") continue;
        const variants = (media.video_info && media.video_info.variants) || [];
        const videoVariants = variants.filter(v => (v.content_type || "").startsWith("video/"));
        if (videoVariants.length) {
            videoVariants.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
            videos.push(videoVariants[0].url);
        }
    }
    // deduplicate while preserving order
    const uniqImages = [...new Set(images)];
    const uniqVideos = [...new Set(videos)];
    return [uniqImages, uniqVideos];
}

function _screen_name_from_url(url) {
    if (typeof url !== "string") return "";
    const m = url.match(/^https?:\/\/(?:x|twitter)\.com\/([^/]+)\/status\//);
    return m ? m[1] : "";
}

function _screen_name_from_media(legacyObj) {
    if (typeof legacyObj !== "object" || legacyObj === null) return "";
    for (const container of ["extended_entities", "entities"]) {
        const mediaArray = py_get(legacyObj, container, {}).media || [];
        for (const m of mediaArray) {
            const url = typeof m === "object" ? py_get(m, "expanded_url", "") : "";
            const screen = _screen_name_from_url(url);
            if (screen) return screen;
        }
    }
    return "";
}

function get_centroid(box) {
    try {
        const ring = box[0];
        if (!Array.isArray(ring) || ring.length < 2 || !ring[0] || !ring[1]) {
            return "";
        }
        const lon = String(Number(((ring[0][0] + ring[1][0]) / 2).toFixed(6)));
        const lat = String(Number(((ring[0][1] + ring[1][1]) / 2).toFixed(6)));
        return `${lon},${lat}`;
    } catch (e) {
        return "";
    }
}

export function map_item(item) {
    if (py_get(item, "rest_id") && py_get(item, "details")) {
        return new MappedItem(map_item_modern2026(item));
    } else if (py_get(item, "rest_id")) {
        return new MappedItem(map_item_modern(item));
    } else if (py_get(item, "type") === "adaptive") {
        return new MappedItem(map_item_legacy(item));
    } else {
        throw new MapItemException("Unsupported item shape");
    }
}
// === end auto-generated ===
