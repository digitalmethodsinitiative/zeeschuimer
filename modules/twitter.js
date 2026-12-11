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
// map_user, get_note_result, get_full_text, get_entities, get_media, _screen_name_from_url, _screen_name_from_media, get_centroid are defined inline above.

export function map_item(item) {
    // Determine which mapping function to use based on the shape of the item
    const hasRestId = py_truthy(py_get(item, 'rest_id'));
    const hasDetails = Object.prototype.hasOwnProperty.call(item, 'details');
    const type = py_get(item, 'type');

    if (hasRestId && hasDetails) {
        return new MappedItem(map_item_modern2026(item));
    }
    if (hasRestId) {
        return new MappedItem(map_item_modern(item));
    }
    if (type === 'adaptive') {
        return new MappedItem(map_item_legacy(item));
    }
    throw new MapItemException('Unrecognised tweet shape');
}

function map_item_modern(tweet) {
    // Resolve author information, falling back to media URLs when user object is missing
    const coreUserResult = py_get(py_get(py_get(tweet, 'core', {}), 'user_results', {}), 'result', {});
    const author = map_user(coreUserResult);
    const authorScreenName = author.screen_name || _screen_name_from_media(py_get(tweet, 'legacy', {}));
    const authorFullname = author.fullname;
    const authorAvatarUrl = author.avatar_url;
    const authorBannerUrl = author.banner_url;
    const authorVerified = author.verified;
    const authorFollowers = author.followers;
    const authorFollowing = author.following;
    const authorBio = author.bio;
    const authorLocation = author.location;

    const tweetLink = authorScreenName
        ? `https://x.com/${authorScreenName}/status/${py_get(tweet, 'id')}`
        : `https://x.com/i/web/status/${py_get(tweet, 'rest_id')}`;

    // Parse timestamp from legacy.created_at (e.g. "Tue Mar 21 12:34:56 +0000 2023");
    // without one formatUtcTimestamp() throws, as 4CAT's strptime() raises
    const legacyCreatedAt = py_get(py_get(tweet, 'legacy', {}), 'created_at');
    const ts = new Date(legacyCreatedAt === null ? NaN : legacyCreatedAt);
    const unixTs = Math.floor(ts.getTime() / 1000);
    const timestampStr = formatUtcTimestamp(unixTs);

    let withheld = false;
    let body = get_full_text(tweet);

    // Retweet handling
    const retweet = py_get(py_get(tweet, 'legacy', {}), 'retweeted_status_result');
    let retweetedUser = '';
    if (py_truthy(retweet)) {
        // unwrapped into a local: writing it back into retweet.result, as
        // 4CAT does, would change the stored item
        let rtResult = py_get(retweet, 'result', {});
        if (rtResult && 'tweet' in rtResult) {
            rtResult = rtResult.tweet;
        }
        const rtCoreUserResult = py_get(py_get(py_get(rtResult, 'core', {}), 'user_results', {}), 'result', {});
        retweetedUser = map_user(rtCoreUserResult).screen_name || _screen_name_from_media(py_get(rtResult, 'legacy', {}));
        if (py_get(py_get(rtResult, 'legacy', {}), 'withheld_scope')) {
            withheld = true;
            body = get_full_text(rtResult);
        } else {
            body = `RT @${retweetedUser}: ${get_full_text(rtResult)}`;
        }
    }

    // Quote tweet handling, unwrapped into quoteResult rather than into the
    // item, as with the retweet
    const quoteTweet = py_get(tweet, 'quoted_status_result');
    let quoteResult = py_get(quoteTweet, 'result', {});
    if (py_truthy(quoteTweet) && quoteResult && 'tweet' in quoteResult) {
        quoteResult = quoteResult.tweet;
    }
    const quoteWithheld = py_truthy(quoteTweet) && 'tombstone' in quoteResult;
    let quoteAuthor = '';
    let quoteBody = '';
    let quoteImages = [];
    let quoteVideos = [];
    if (py_truthy(quoteTweet) && !quoteWithheld) {
        const quoteCoreUserResult = py_get(py_get(py_get(quoteResult, 'core', {}), 'user_results', {}), 'result', {});
        quoteAuthor = map_user(quoteCoreUserResult).screen_name || _screen_name_from_media(py_get(quoteResult, 'legacy', {}));
        quoteBody = get_full_text(quoteResult);
        const mediaTuple = get_media(quoteResult);
        quoteImages = mediaTuple[0];
        quoteVideos = mediaTuple[1];
    }

    // Quote tweet ID and detection
    let quoteTweetId = py_get(py_get(tweet, 'legacy', {}), 'quoted_status_id_str', '');
    if (!quoteTweetId && py_truthy(quoteTweet)) {
        quoteTweetId = py_get(quoteResult, 'rest_id', '');
    }
    const isQuoteTweet = Boolean(quoteTweetId || py_truthy(quoteTweet) || py_truthy(py_get(py_get(tweet, 'legacy', {}), 'is_quote_status')));
    if (!quoteAuthor) {
        const permalink = py_get(py_get(py_get(tweet, 'legacy', {}), 'quoted_status_permalink', {}), 'expanded', '');
        quoteAuthor = _screen_name_from_url(permalink);
    }

    const mediaTuple = get_media(tweet);
    const images = mediaTuple[0];
    const videos = mediaTuple[1];
    const entities = get_entities(tweet);

    return {
        collected_from_url: readable_url(py_get(py_get(tweet, '__import_meta', {}), 'source_platform_url', '')),
        id: py_get(tweet, 'rest_id'),
        thread_id: py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str'),
        timestamp: timestampStr,
        unix_timestamp: unixTs,
        link: tweetLink,
        body: body,
        author: authorScreenName,
        author_fullname: authorFullname,
        author_id: py_get(py_get(tweet, 'legacy', {}), 'user_id_str'),
        author_avatar_url: authorAvatarUrl,
        author_banner_url: authorBannerUrl,
        author_followers: authorFollowers,
        author_following: authorFollowing,
        author_bio: authorBio,
        author_location: authorLocation,
        verified: authorVerified,
        source: strip_tags(py_get(tweet, 'source', '')),
        language_guess: py_get(py_get(tweet, 'legacy', {}), 'lang'),
        possibly_sensitive: (py_get(tweet, 'possibly_sensitive', false) || py_get(py_get(tweet, 'legacy', {}), 'possibly_sensitive', false)) ? 'yes' : 'no',
        retweet_count: py_get(py_get(tweet, 'legacy', {}), 'retweet_count'),
        reply_count: py_get(py_get(tweet, 'legacy', {}), 'reply_count'),
        like_count: py_get(py_get(tweet, 'legacy', {}), 'favorite_count'),
        quote_count: py_get(py_get(tweet, 'legacy', {}), 'quote_count'),
        impression_count: py_get(py_get(tweet, 'views', {}), 'count', ''),
        is_retweet: py_truthy(retweet) ? 'yes' : 'no',
        retweeted_user: retweetedUser,
        is_quote_tweet: isQuoteTweet ? 'yes' : 'no',
        quote_tweet_id: quoteTweetId,
        quote_author: quoteAuthor,
        quote_body: quoteBody,
        quote_images: quoteImages.join(','),
        quote_videos: quoteVideos.join(','),
        is_quote_withheld: quoteWithheld ? 'yes' : 'no',
        is_reply: String(py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str')) !== String(py_get(tweet, 'rest_id')) ? 'yes' : 'no',
        replied_author: py_get(py_get(tweet, 'legacy', {}), 'in_reply_to_screen_name', ''),
        is_withheld: withheld ? 'yes' : 'no',
        hashtags: (entities.hashtags || []).map(h => h.text).join(','),
        urls: (entities.urls || []).map(u => py_get(u, 'expanded_url', u.display_url)).join(','),
        images: images.join(','),
        videos: videos.join(','),
        mentions: (entities.user_mentions || []).map(m => m.screen_name).join(','),
        long_lat: py_get(py_get(tweet, 'legacy', {}), 'place') ? get_centroid(py_get(py_get(py_get(tweet, 'legacy', {}), 'place'), 'bounding_box', {}).coordinates) : '',
        place_name: py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'full_name', ''),
    };
}

function map_item_legacy(tweet) {
    // without a date formatUtcTimestamp() throws, as 4CAT's strptime() raises
    const legacyCreatedAt = py_get(py_get(tweet, 'legacy', {}), 'created_at');
    const ts = new Date(legacyCreatedAt === null ? NaN : legacyCreatedAt);
    const unixTs = Math.floor(ts.getTime() / 1000);
    const timestampStr = formatUtcTimestamp(unixTs);
    const tweetId = py_get(py_get(tweet, 'legacy', {}), 'id_str');

    // Retweet handling (legacy schema). 4CAT writes the text it builds back
    // into tweet["legacy"]["full_text"]; here it goes into body, so that the
    // stored item stays as it was
    let body = py_get(py_get(tweet, 'legacy', {}), 'full_text');
    const retweet = py_get(py_get(tweet, 'legacy', {}), 'retweeted_status_result');
    if (py_truthy(retweet)) {
        const retweetLegacy = py_get(py_get(retweet, 'result', {}), 'legacy', {});
        if (py_get(retweetLegacy, 'withheld_status')) {
            // withheld – keep full_text from the retweeted tweet
            body = retweetLegacy.full_text;
        } else {
            const rtUserScreen = py_get(py_get(py_get(retweet, 'result', {}), 'core', {}), 'user_results', {});
            const rtScreen = py_get(rtUserScreen, 'result', {});
            const screenName = py_get(rtScreen, 'legacy', {});
            const tText = `RT @${py_get(screenName, 'screen_name')} ${py_get(py_get(retweet, 'result', {}), 'legacy', {}).full_text}`;
            body = tText;
        }
    }

    // Quote tweet handling (legacy schema), unwrapped into quoteResult rather
    // than into the item
    const quoteTweet = py_get(tweet, 'quoted_status_result');
    let quoteResult = py_get(quoteTweet, 'result', {});
    if (py_truthy(quoteTweet) && quoteResult && 'tweet' in quoteResult) {
        quoteResult = quoteResult.tweet;
    }
    let quoteTweetId = py_get(py_get(tweet, 'legacy', {}), 'quoted_status_id_str', '');
    if (!quoteTweetId && py_truthy(quoteTweet)) {
        quoteTweetId = py_get(quoteResult, 'rest_id', '');
    }
    const isQuoteTweet = Boolean(quoteTweetId || py_truthy(quoteTweet) || py_truthy(py_get(py_get(tweet, 'legacy', {}), 'is_quote_status')));
    let quoteAuthor = '';
    if (py_truthy(quoteTweet)) {
        const quoteCoreUser = py_get(py_get(quoteResult, 'core', {}), 'user_results', {});
        quoteAuthor = py_get(py_get(quoteCoreUser, 'result', {}), 'legacy', {}).screen_name || '';
    }
    if (!quoteAuthor) {
        const permalink = py_get(py_get(py_get(tweet, 'legacy', {}), 'quoted_status_permalink', {}), 'expanded', '');
        quoteAuthor = _screen_name_from_url(permalink);
    }

    return {
        collected_from_url: readable_url(py_get(py_get(tweet, '__import_meta', {}), 'source_platform_url', '')),
        id: tweetId,
        thread_id: py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str'),
        timestamp: timestampStr,
        unix_timestamp: unixTs,
        link: `https://x.com/${py_get(py_get(tweet, 'user', {}), 'screen_name')}/status/${tweetId}`,
        body: body,
        author: py_get(py_get(tweet, 'user', {}), 'screen_name'),
        author_fullname: py_get(py_get(tweet, 'user', {}), 'name'),
        author_id: py_get(py_get(tweet, 'user', {}), 'id_str'),
        author_avatar_url: '',
        author_banner_url: '',
        author_followers: py_get(py_get(tweet, 'user', {}), 'followers_count', ''),
        author_following: py_get(py_get(tweet, 'user', {}), 'friends_count', ''),
        author_bio: py_get(py_get(tweet, 'user', {}), 'description', ''),
        author_location: py_get(py_get(tweet, 'user', {}), 'location', ''),
        verified: '',
        source: strip_tags(py_get(py_get(tweet, 'legacy', {}), 'source', '')),
        language_guess: py_get(py_get(tweet, 'legacy', {}), 'lang'),
        possibly_sensitive: py_get(py_get(tweet, 'legacy', {}), 'possibly_sensitive') ? 'yes' : 'no',
        retweet_count: py_get(py_get(tweet, 'legacy', {}), 'retweet_count'),
        reply_count: py_get(py_get(tweet, 'legacy', {}), 'reply_count'),
        like_count: py_get(py_get(tweet, 'legacy', {}), 'favorite_count'),
        quote_count: py_get(py_get(tweet, 'legacy', {}), 'quote_count'),
        impression_count: py_get(py_get(tweet, 'ext_views', {}), 'count', ''),
        is_retweet: py_truthy(retweet) ? 'yes' : 'no',
        retweeted_user: py_truthy(retweet) ? py_get(py_get(py_get(retweet, 'result', {}), 'core', {}), 'user_results', {}).result?.legacy?.screen_name || '' : '',
        is_quote_tweet: isQuoteTweet ? 'yes' : 'no',
        quote_tweet_id: quoteTweetId,
        quote_author: quoteAuthor,
        quote_body: '',
        quote_images: '',
        quote_videos: '',
        is_quote_withheld: '',
        is_reply: String(py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str')) !== tweetId ? 'yes' : 'no',
        replied_author: py_get(py_get(tweet, 'legacy', {}), 'in_reply_to_screen_name') || '',
        is_withheld: py_truthy(retweet) && py_get(py_get(py_get(retweet, 'result', {}), 'legacy', {}), 'withheld_status') ? 'yes' : 'no',
        hashtags: (py_get(py_get(py_get(tweet, 'legacy', {}), 'entities', {}), 'hashtags') || []).map(h => h.text).join(','),
        urls: (py_get(py_get(py_get(tweet, 'legacy', {}), 'entities', {}), 'urls') || []).map(u => py_get(u, 'expanded_url', u.display_url)).join(','),
        images: (py_get(py_get(py_get(tweet, 'legacy', {}), 'extended_entities', {}), 'media') || []).filter(m => m.type === 'photo').map(m => m.media_url_https).join(','),
        videos: (py_get(py_get(py_get(tweet, 'legacy', {}), 'extended_entities', {}), 'media') || []).filter(m => m.type === 'video').map(m => m.video_info?.variants?.[0]?.url).join(','),
        mentions: (py_get(py_get(py_get(tweet, 'legacy', {}), 'entities', {}), 'user_mentions') || []).map(m => m.screen_name).join(','),
        long_lat: py_get(py_get(tweet, 'legacy', {}), 'place') ? get_centroid(py_get(py_get(py_get(tweet, 'legacy', {}), 'place'), 'bounding_box', {}).coordinates) : '',
        place_name: py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'full_name', ''),
    };
}

function map_item_modern2026(tweet) {
    const tweetId = py_get(tweet, 'rest_id');
    // int(created_at_ms), as 4CAT reads it; a missing or non-numeric value
    // makes formatUtcTimestamp() throw, as it makes 4CAT's int() raise
    const createdAtMs = py_get(py_get(tweet, 'details', {}), 'created_at_ms');
    const ts = new Date(createdAtMs === null ? NaN : Math.trunc(Number(createdAtMs)));
    const unixTs = Math.floor(ts.getTime() / 1000);
    const timestampStr = formatUtcTimestamp(unixTs);

    const quotedResults = py_get(tweet, 'quoted_tweet_results') || {};
    const quotedTweet = py_get(quotedResults, 'result') || {};
    // reply_to_results is the replied-to post itself, without a "result" level
    const repliedTweetRaw = py_get(tweet, 'reply_to_results');
    const repliedTweet = py_truthy(repliedTweetRaw) ? repliedTweetRaw : {};
    const repostedTweetRaw = py_get(py_get(tweet, 'legacy', {}), 'retweeted_status_results');
    const repostedTweet = py_truthy(repostedTweetRaw) ? repostedTweetRaw.result : {};

    // Unwrap possible nested "tweet" field
    const quoted = py_get(quotedTweet, 'tweet', quotedTweet);
    const replied = py_get(repliedTweet, 'tweet', repliedTweet);
    const reposted = py_get(repostedTweet, 'tweet', repostedTweet);

    // a quoted post that was deleted or is otherwise unavailable doesn't have the post's details
    const quoteAvailable = 'details' in quoted;

    // A quote links to the quoted post. A repost of a quote has only that
    // link, not the quoted post, and counts as a quote, as it did in X's
    // earlier format
    const quoteLink = py_get(py_get(py_get(tweet, 'legacy', {}), 'quoted_status_permalink') || {}, 'expanded', '');
    const quoteLinkId = quoteLink.match(/\/status\/(\d+)/);
    const quoteTweetId = py_get(quotedResults, 'rest_id') || (quoteLinkId ? quoteLinkId[1] : '');

    const userAuthor = py_get(py_get(py_get(tweet, 'core', {}), 'user_results', {}), 'result', {});
    const userQuoted = quoteAvailable ? quoted.core.user_results.result : {};
    const userReplied = py_truthy(replied) ? (py_get(py_get(tweet, 'reply_to_user_results', {}), 'result', {})) : {};
    const userReposted = py_truthy(reposted) ? (py_get(py_get(py_get(reposted, 'core', {}), 'user_results', {}), 'result', {})) : {};

    // for a repost of a quote, the quoted post is inside the reposted post
    const repostedQuoteResult = py_get(py_get(reposted, 'quoted_tweet_results') || {}, 'result') || {};
    const repostedQuote = py_get(repostedQuoteResult, 'tweet', repostedQuoteResult);

    // the link has the author's name too, but not always with the right
    // capitals, so it comes last
    let quoteAuthor;
    if (quoteAvailable) {
        quoteAuthor = userQuoted.core.screen_name;
    } else if ('details' in repostedQuote) {
        quoteAuthor = repostedQuote.core.user_results.result.core.screen_name;
    } else {
        quoteAuthor = _screen_name_from_url(quoteLink);
    }

    const tweetMedia = get_media(tweet);
    const quotedMedia = quoteAvailable ? get_media(quoted) : [[], []];

    const verification = py_get(userAuthor, 'verification') || {};
    const verified = py_get(verification, 'verified_type') || (py_get(verification, 'is_blue_verified') ? 'Blue' : '');

    // X shortens the text of a repost, so rebuild it from the reposted post
    let body = get_full_text(tweet);
    if (py_truthy(reposted)) {
        body = 'RT @' + userReposted.core.screen_name + ': ' + get_full_text(reposted);
    }

    // The hashtags, links and mentions next to a shortened long post stop
    // where its text is cut off; the full lists are with its full text
    const note = get_note_result(tweet);
    let hashtagEntities, urlEntities, mentionEntities;
    if (py_len(py_get(note, 'text', '')) > py_len(py_get(tweet.details, 'full_text', ''))) {
        const entitySet = py_get(note, 'entity_set') || {};
        hashtagEntities = py_get(entitySet, 'hashtags', []);
        urlEntities = py_get(entitySet, 'urls', []);
        mentionEntities = py_get(entitySet, 'user_mentions', []);
    } else {
        hashtagEntities = py_get(tweet.details, 'hashtag_entities', []);
        urlEntities = py_get(tweet, 'url_entities', []);
        mentionEntities = py_get(tweet, 'mention_entities', []);
    }

    return {
        collected_from_url: readable_url(py_get(py_get(tweet, '__import_meta', {}), 'source_platform_url', '')),
        id: tweetId,
        thread_id: py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str'),
        timestamp: timestampStr,
        unix_timestamp: unixTs,
        link: `https://x.com/${py_get(userAuthor, 'core', {}).screen_name}/status/${tweetId}`,
        body: body,
        is_promoted: py_get(tweet, 'is_promoted') ? 'yes' : 'no',
        author: py_get(userAuthor, 'core', {}).screen_name,
        author_fullname: py_get(userAuthor, 'core', {}).name,
        author_id: py_get(userAuthor, 'rest_id'),
        author_avatar_url: py_get(userAuthor, 'avatar', {}).image_url,
        author_banner_url: '',
        author_followers: py_get(py_get(userAuthor, 'relationship_counts', {}), 'followers'),
        author_following: py_get(py_get(userAuthor, 'relationship_counts', {}), 'following'),
        author_bio: py_get(py_get(userAuthor, 'profile_bio', {}), 'description'),
        author_location: py_get(py_get(userAuthor, 'location', {}), 'location'),
        verified: verified,
        source: '',
        language_guess: py_get(py_get(tweet, 'legacy', {}), 'lang'),
        possibly_sensitive: py_get(py_get(tweet, 'legacy', {}), 'possibly_sensitive') ? 'yes' : 'no',
        retweet_count: py_get(py_get(tweet, 'counts', {}), 'retweet_count'),
        reply_count: py_get(py_get(tweet, 'counts', {}), 'reply_count'),
        like_count: py_get(py_get(tweet, 'counts', {}), 'favorite_count'),
        quote_count: py_get(py_get(tweet, 'counts', {}), 'quote_count'),
        impression_count: py_get(py_get(tweet, 'views', {}), 'count', ''),
        is_retweet: py_truthy(reposted) ? 'yes' : 'no',
        retweeted_user: py_truthy(reposted) ? py_get(py_get(userReposted, 'core', {}), 'screen_name') : '',
        is_quote_tweet: (py_truthy(quoted) || quoteLink) ? 'yes' : 'no',
        quote_tweet_id: quoteTweetId,
        quote_author: quoteAuthor,
        quote_body: quoteAvailable ? get_full_text(quoted) : '',
        quote_images: quotedMedia[0].join(','),
        quote_videos: quotedMedia[1].join(','),
        is_quote_withheld: (py_truthy(quoted) && !quoteAvailable) ? 'yes' : 'no',
        is_reply: String(py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str')) !== tweetId ? 'yes' : 'no',
        replied_author: py_truthy(replied) ? py_get(py_get(userReplied, 'core', {}), 'screen_name') : '',
        is_withheld: '',
        hashtags: hashtagEntities.map(h => h.text).join(','),
        urls: urlEntities.map(u => py_get(u, 'expanded_url', py_get(u, 'display_url', u.url))).join(','),
        images: tweetMedia[0].join(','),
        videos: tweetMedia[1].join(','),
        mentions: mentionEntities.map(m => m.screen_name).join(','),
        long_lat: py_truthy(py_get(py_get(tweet, 'place', {}), 'bounding_box')) ? get_centroid(tweet.place.bounding_box.coordinates) : '',
        place_name: py_truthy(py_get(tweet, 'place')) ? tweet.place.full_name : '',
    };
}

function map_user(userResult) {
    if (typeof userResult !== 'object' || userResult === null) {
        userResult = {};
    }
    const core = py_get(userResult, 'core') || {};
    const legacy = py_get(userResult, 'legacy') || {};
    const avatar = py_get(userResult, 'avatar') || {};
    const banner = py_get(userResult, 'banner') || {};
    const counts = py_get(userResult, 'relationship_counts') || {};
    const profileBio = py_get(userResult, 'profile_bio') || {};
    const location = py_get(userResult, 'location') || {};

    function first(...values) {
        for (const v of values) {
            if (v !== null && v !== undefined) {
                return v;
            }
        }
        return '';
    }

    return {
        screen_name: core.screen_name || legacy.screen_name || '',
        fullname: core.name || legacy.name || '',
        avatar_url: avatar.image_url || legacy.profile_image_url_https || '',
        banner_url: banner.image_url || legacy.profile_banner_url || '',
        verified: py_get(userResult, 'is_blue_verified', ''),
        followers: first(py_get(counts, 'followers'), py_get(legacy, 'followers_count')),
        following: first(py_get(counts, 'following'), py_get(legacy, 'friends_count')),
        bio: first(py_get(profileBio, 'description'), py_get(legacy, 'description')),
        location: first(py_get(location, 'location'), py_get(legacy, 'location')),
    };
}

function get_note_result(tweet) {
    const note = py_get(tweet, 'note_tweet') || {};
    return py_get(py_get(note, 'note_tweet_results', {}), 'result', {});
}

function get_full_text(tweet) {
    // X's 2026 format keeps the text in `details` rather than `legacy`
    const details = py_get(tweet, 'details');
    const legacy = py_get(tweet, 'legacy');
    const textSource = py_truthy(details) ? details : (py_truthy(legacy) ? legacy : {});
    const text = py_get(textSource, 'full_text', '');
    const noteText = py_get(get_note_result(tweet), 'text', '');
    return py_len(noteText) > py_len(text) ? noteText : text;
}

// Python's len() of a string counts code points, .length UTF-16 units: an
// emoji outside the Basic Multilingual Plane is one in Python and two here
function py_len(text) {
    return [...text].length;
}

function get_entities(tweet) {
    const entities = py_get(py_get(tweet, 'legacy', {}), 'entities') || {};
    const note = get_note_result(tweet);
    const noteEntities = py_get(note, 'entity_set');
    if (!py_truthy(noteEntities)) {
        return entities;
    }
    if (py_len(py_get(note, 'text', '')) <= py_len(py_get(py_get(tweet, 'legacy', {}), 'full_text', ''))) {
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
    const legacy = py_get(tweet, 'legacy') || {};
    const extended = py_get(legacy, 'extended_entities', {});
    const entitiesMedia = py_get(py_get(legacy, 'entities', {}), 'media') || [];
    const mediaEntities2 = py_get(tweet, 'media_entities2') || [];
    const mediaItems = [];
    if (Array.isArray(py_get(extended, 'media'))) {
        mediaItems.push(...py_get(extended, 'media'));
    }
    if (Array.isArray(entitiesMedia)) {
        mediaItems.push(...entitiesMedia);
    }
    if (Array.isArray(mediaEntities2)) {
        mediaItems.push(...mediaEntities2);
    }
    for (const media of mediaItems) {
        if (!media.media_url_https) continue;
        images.push(media.media_url_https);
        if (media.type !== 'video' && media.type !== 'animated_gif') continue;
        const variants = (py_get(media, 'video_info') || {}).variants || [];
        const videoVariants = variants.filter(v => (v.content_type || '').startsWith('video/'));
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
    if (typeof url !== 'string') return '';
    const m = url.match(/^https?:\/\/(?:x|twitter)\.com\/([^/]+)\/status\//);
    return m ? m[1] : '';
}

function _screen_name_from_media(legacyObj) {
    if (typeof legacyObj !== 'object' || legacyObj === null) return '';
    for (const container of ['extended_entities', 'entities']) {
        const mediaList = py_get(py_get(legacyObj, container, {}), 'media') || [];
        for (const m of mediaList) {
            const url = typeof m === 'object' ? py_get(m, 'expanded_url', '') : '';
            const sn = _screen_name_from_url(url);
            if (sn) return sn;
        }
    }
    return '';
}

function get_centroid(box) {
    try {
        const ring = box[0];
        if (!Array.isArray(ring) || ring.length < 2 || !py_truthy(ring[0]) || !py_truthy(ring[1])) {
            return '';
        }
        // anything but four numbers makes 4CAT's sums raise, which it answers with ""
        const corners = [ring[0][0], ring[1][0], ring[0][1], ring[1][1]];
        if (!corners.every(value => typeof value === 'number')) {
            return '';
        }
        const lon = py_round_str((ring[0][0] + ring[1][0]) / 2);
        const lat = py_round_str((ring[0][1] + ring[1][1]) / 2);
        return `${lon},${lat}`;
    } catch (e) {
        return '';
    }
}

// str(round(value, 6)) as Python writes it: a tie goes to the even digit,
// a whole number keeps its ".0", and anything under 1e-4 gets an exponent
function py_round_str(value) {
    let rounded = value.toFixed(6);
    // toFixed() rounds a tie away from zero instead. A double can only be
    // exactly halfway at the sixth decimal if it is an odd multiple of 1/128
    if (Number.isInteger(value * 128) && value.toFixed(7).endsWith('5') && Number(rounded.slice(-1)) % 2) {
        rounded = value.toFixed(7).slice(0, -1);
    }
    const number = Number(rounded);
    if (Object.is(number, -0)) {
        return '-0.0';
    }
    if (number !== 0 && Math.abs(number) < 1e-4) {
        // Python writes the exponent with at least two digits: 5e-05, not 5e-5
        return number.toExponential().replace(/e([+-])(\d)$/, (match, sign, digit) => `e${sign}0${digit}`);
    }
    return Number.isInteger(number) ? `${number}.0` : String(number);
}
// === end auto-generated ===
