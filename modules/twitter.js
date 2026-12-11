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
  // user object may be missing; recover what we can
  const userResult = py_get(py_get(py_get(tweet, 'core', {}), 'user_results', {}), 'result', {});
  const author = map_user(userResult);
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

  // Parse created_at string (e.g. "Tue Mar 21 12:34:56 +0000 2023")
  const createdAtStr = py_get(py_get(tweet, 'legacy', {}), 'created_at', '');
  const tsMs = Date.parse(createdAtStr);
  const unixSec = Math.floor(tsMs / 1000);
  const timestamp = formatUtcTimestamp(unixSec);

  let withheld = false;
  let body = get_full_text(tweet);

  const retweet = py_get(py_get(tweet, 'legacy', {}), 'retweeted_status_result');
  let retweetedUser = '';
  if (retweet) {
    if (py_get(retweet, 'result', {}).tweet) {
      retweet.result = retweet.result.tweet;
    }
    const rtResult = py_get(retweet, 'result', {});
    const rtUserResult = py_get(py_get(py_get(rtResult, 'core', {}), 'user_results', {}), 'result', {});
    retweetedUser = map_user(rtUserResult).screen_name || _screen_name_from_media(py_get(rtResult, 'legacy', {}));
    if (py_get(py_get(rtResult, 'legacy', {}), 'withheld_scope')) {
      withheld = true;
      body = get_full_text(rtResult);
    } else {
      body = `RT @${retweetedUser}: ${get_full_text(rtResult)}`;
    }
  }

  let quoteTweet = py_get(tweet, 'quoted_status_result');
  if (quoteTweet && py_get(quoteTweet, 'result', {}).tweet) {
    quoteTweet.result = quoteTweet.result.tweet;
  }
  const quoteWithheld = quoteTweet && py_get(py_get(quoteTweet, 'result', {}), 'tombstone') ? true : false;

  let quoteAuthor = '';
  let quoteBody = '';
  let quoteImages = [];
  let quoteVideos = [];
  if (quoteTweet && !quoteWithheld) {
    const quoteResult = py_get(quoteTweet, 'result', {});
    const quoteUserResult = py_get(py_get(py_get(quoteResult, 'core', {}), 'user_results', {}), 'result', {});
    quoteAuthor = map_user(quoteUserResult).screen_name || _screen_name_from_media(py_get(quoteResult, 'legacy', {}));
    quoteBody = get_full_text(quoteResult);
    const media = get_media(quoteResult);
    quoteImages = media[0];
    quoteVideos = media[1];
  }

  let quoteTweetId = py_get(py_get(tweet, 'legacy', {}), 'quoted_status_id_str', '');
  if (!quoteTweetId && quoteTweet) {
    quoteTweetId = py_get(py_get(quoteTweet, 'result', {}), 'rest_id', '');
  }
  const isQuoteTweet = Boolean(quoteTweetId || quoteTweet || py_get(py_get(tweet, 'legacy', {}), 'is_quote_status'));
  if (!quoteAuthor) {
    const permalink = py_get(py_get(py_get(tweet, 'legacy', {}), 'quoted_status_permalink', {}), 'expanded', '');
    quoteAuthor = _screen_name_from_url(permalink);
  }

  const mediaResult = get_media(tweet);
  const images = mediaResult[0];
  const videos = mediaResult[1];
  const entities = get_entities(tweet);

  return {
    collected_from_url: readable_url(py_get(py_get(item, '__import_meta', {}), 'source_platform_url', '')),
    id: py_get(tweet, 'rest_id'),
    thread_id: py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str'),
    timestamp: timestamp,
    unix_timestamp: unixSec,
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
    is_retweet: retweet ? 'yes' : 'no',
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
    urls: (entities.urls || []).map(u => u.expanded_url || u.display_url).join(','),
    images: images.join(','),
    videos: videos.join(','),
    mentions: (entities.user_mentions || []).map(m => m.screen_name).join(','),
    long_lat: py_get(py_get(tweet, 'legacy', {}), 'place') ? get_centroid(py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'bounding_box', {}.coordinates) : '',
    place_name: py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'full_name', ''),
  };
}

function map_item_legacy(tweet) {
  const createdAtStr = py_get(py_get(tweet, 'legacy', {}), 'created_at', '');
  const tsMs = Date.parse(createdAtStr);
  const unixSec = Math.floor(tsMs / 1000);
  const timestamp = formatUtcTimestamp(unixSec);

  const tweetId = py_get(py_get(tweet, 'legacy', {}), 'id_str');
  let withheld = false;

  const retweet = py_get(py_get(tweet, 'legacy', {}), 'retweeted_status_result');
  if (retweet) {
    const retweetLegacy = py_get(py_get(retweet, 'result', {}), 'legacy', {});
    if (py_get(retweetLegacy, 'withheld_status')) {
      withheld = true;
      // In the original Python they replace full_text; we will just use the existing full_text later
    } else {
      const rtUserScreen = py_get(py_get(py_get(py_get(retweet, 'result', {}), 'core', {}), 'user_results', {}), 'result', {}).legacy.screen_name;
      const rtFull = py_get(retweetLegacy, 'full_text', '');
      // prepend RT marker
      const newFull = `RT @${rtUserScreen} ${rtFull}`;
      // store back for later use
      tweet.legacy = { ...py_get(tweet, 'legacy', {}), full_text: newFull };
    }
  }

  const quoteTweet = py_get(tweet, 'quoted_status_result');
  if (quoteTweet && py_get(quoteTweet, 'result', {}).tweet) {
    quoteTweet.result = quoteTweet.result.tweet;
  }

  const quoteTweetId = py_get(py_get(tweet, 'legacy', {}), 'quoted_status_id_str', '');
  let finalQuoteId = quoteTweetId;
  if (!finalQuoteId && quoteTweet) {
    finalQuoteId = py_get(py_get(quoteTweet, 'result', {}), 'rest_id', '');
  }
  const isQuoteTweet = Boolean(finalQuoteId || quoteTweet || py_get(py_get(tweet, 'legacy', {}), 'is_quote_status'));
  let quoteAuthor = '';
  if (quoteTweet) {
    quoteAuthor = py_get(py_get(py_get(py_get(quoteTweet, 'result', {}), 'core', {}), 'user_results', {}), 'result', {}).legacy.screen_name || '';
  }
  if (!quoteAuthor) {
    const permalink = py_get(py_get(py_get(tweet, 'legacy', {}), 'quoted_status_permalink', {}), 'expanded', '');
    quoteAuthor = _screen_name_from_url(permalink);
  }

  return {
    collected_from_url: readable_url(py_get(py_get(tweet, '__import_meta', {}), 'source_platform_url', '')),
    id: tweetId,
    thread_id: py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str'),
    timestamp: timestamp,
    unix_timestamp: unixSec,
    link: `https://x.com/${py_get(tweet, 'user', {}).screen_name}/status/${tweetId}`,
    body: py_get(py_get(tweet, 'legacy', {}), 'full_text', ''),
    author: py_get(tweet, 'user', {}).screen_name,
    author_fullname: py_get(tweet, 'user', {}).name,
    author_id: py_get(tweet, 'user', {}).id_str,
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
    is_retweet: retweet ? 'yes' : 'no',
    retweeted_user: retweet ? py_get(py_get(py_get(py_get(retweet, 'result', {}), 'core', {}), 'user_results', {}), 'result', {}).legacy.screen_name : '',
    is_quote_tweet: isQuoteTweet ? 'yes' : 'no',
    quote_tweet_id: finalQuoteId,
    quote_author: quoteAuthor,
    quote_body: '',
    quote_images: '',
    quote_videos: '',
    is_quote_withheld: '',
    is_reply: String(py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str')) !== tweetId ? 'yes' : 'no',
    replied_author: py_get(py_get(tweet, 'legacy', {}), 'in_reply_to_screen_name', ''),
    is_withheld: withheld ? 'yes' : 'no',
    hashtags: (py_get(py_get(py_get(tweet, 'legacy', {}), 'entities', {}), 'hashtags', [])).map(h => h.text).join(','),
    urls: (py_get(py_get(py_get(tweet, 'legacy', {}), 'entities', {}), 'urls', [])).map(u => u.expanded_url || u.display_url).join(','),
    images: (py_get(py_get(py_get(tweet, 'legacy', {}), 'extended_entities', {}), 'media', []).filter(m => m.type === 'photo').map(m => m.media_url_https).join(','),
    videos: (py_get(py_get(py_get(tweet, 'legacy', {}), 'extended_entities', {}), 'media', []).filter(m => m.type === 'video').map(m => m.video_info.variants[0].url).join(','),
    mentions: (py_get(py_get(py_get(tweet, 'legacy', {}), 'entities', {}), 'user_mentions', [])).map(m => m.screen_name).join(','),
    long_lat: py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'bounding_box') ? get_centroid(py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'bounding_box', {}.coordinates) : '',
    place_name: py_get(py_get(py_get(tweet, 'legacy', {}), 'place', {}), 'full_name', ''),
  };
}

function map_item_modern2026(tweet) {
  const tweetId = py_get(tweet, 'rest_id');
  const createdMs = py_get(py_get(tweet, 'details', {}), 'created_at_ms', 0);
  const unixSec = Math.floor(createdMs / 1000);
  const timestamp = formatUtcTimestamp(unixSec);

  const quotedResults = py_get(tweet, 'quoted_tweet_results', {});
  let quotedTweet = py_get(quotedResults, 'result', {});
  const repliedTweet = py_get(tweet, 'reply_to_results', {});
  let repostedTweet = py_get(py_get(py_get(tweet, 'legacy', {}), 'retweeted_status_results', {}), 'result', {});

  if (quotedTweet.tweet) quotedTweet = quotedTweet.tweet;
  if (repliedTweet.tweet) repliedTweet = repliedTweet.tweet;
  if (repostedTweet.tweet) repostedTweet = repostedTweet.tweet;

  const quoteAvailable = py_get(quotedTweet, 'details') !== undefined;

  const quoteLink = py_get(py_get(py_get(tweet, 'legacy', {}), 'quoted_status_permalink', {}), 'expanded', '');
  const quoteLinkMatch = quoteLink.match(/\/status\/(\d+)/);
  const quoteTweetId = py_get(quotedResults, 'rest_id') || (quoteLinkMatch ? quoteLinkMatch[1] : '');

  const userAuthor = py_get(py_get(py_get(tweet, 'core', {}), 'user_results', {}), 'result', {});
  const userQuoted = quoteAvailable ? py_get(py_get(py_get(quotedTweet, 'core', {}), 'user_results', {}), 'result', {}) : {};
  const userReplied = py_get(py_get(tweet, 'reply_to_user_results', {}), 'result', {});
  const userReposted = py_get(py_get(repostedTweet, 'core', {}), 'user_results', {});

  const repostedQuote = py_get(py_get(py_get(repostedTweet, 'quoted_tweet_results', {}), 'result', {}), 'tweet', {});

  let quoteAuthor = '';
  if (quoteAvailable) {
    quoteAuthor = py_get(userQuoted, 'core', {}).screen_name;
  } else if (py_get(repostedQuote, 'details')) {
    quoteAuthor = py_get(py_get(py_get(repostedQuote, 'core', {}), 'user_results', {}), 'result', {}).core.screen_name;
  } else {
    quoteAuthor = _screen_name_from_url(quoteLink);
  }

  const tweetMedia = get_media(tweet);
  const quotedMedia = quoteAvailable ? get_media(quotedTweet) : [[], []];

  const verification = py_get(userAuthor, 'verification', {});
  const verified = verification.verified_type || (verification.is_blue_verified ? 'Blue' : '');

  let body = get_full_text(tweet);
  if (repostedTweet && Object.keys(repostedTweet).length) {
    const repostedUserScreen = py_get(py_get(userReposted, 'core', {}), 'screen_name');
    body = `RT @${repostedUserScreen}: ${get_full_text(repostedTweet)}`;
  }

  const note = get_note_result(tweet);
  const noteText = py_get(note, 'text', '');
  const fullText = py_get(py_get(tweet, 'details', {}), 'full_text', '');
  let hashtagEntities = [];
  let urlEntities = [];
  let mentionEntities = [];
  if ([...noteText].length > [...fullText].length) {
    const entitySet = py_get(note, 'entity_set', {});
    hashtagEntities = py_get(entitySet, 'hashtags', []);
    urlEntities = py_get(entitySet, 'urls', []);
    mentionEntities = py_get(entitySet, 'user_mentions', []);
  } else {
    hashtagEntities = py_get(py_get(tweet, 'details', {}), 'hashtag_entities', []);
    urlEntities = py_get(tweet, 'url_entities', []);
    mentionEntities = py_get(tweet, 'mention_entities', []);
  }

  return {
    collected_from_url: readable_url(py_get(py_get(tweet, '__import_meta', {}), 'source_platform_url', '')),
    id: tweetId,
    thread_id: py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str'),
    timestamp: timestamp,
    unix_timestamp: unixSec,
    link: `https://x.com/${py_get(userAuthor, 'core', {}).screen_name}/status/${tweetId}`,
    body: body,
    is_promoted: py_get(tweet, 'is_promoted') ? 'yes' : 'no',
    author: py_get(userAuthor, 'core', {}).screen_name,
    author_fullname: py_get(userAuthor, 'core', {}).name,
    author_id: py_get(userAuthor, 'rest_id'),
    author_avatar_url: py_get(userAuthor, 'avatar', {}).image_url,
    author_banner_url: '',
    author_followers: py_get(userAuthor, 'relationship_counts', {}).followers,
    author_following: py_get(userAuthor, 'relationship_counts', {}).following,
    author_bio: py_get(userAuthor, 'profile_bio', {}).description,
    author_location: py_get(userAuthor, 'location', {}).location,
    verified: verified,
    source: '',
    language_guess: py_get(py_get(tweet, 'legacy', {}), 'lang'),
    possibly_sensitive: py_get(py_get(tweet, 'legacy', {}), 'possibly_sensitive') ? 'yes' : 'no',
    retweet_count: py_get(py_get(tweet, 'counts', {}), 'retweet_count'),
    reply_count: py_get(py_get(tweet, 'counts', {}), 'reply_count'),
    like_count: py_get(py_get(tweet, 'counts', {}), 'favorite_count'),
    quote_count: py_get(py_get(tweet, 'counts', {}), 'quote_count'),
    impression_count: py_get(py_get(tweet, 'views', {}), 'count', ''),
    is_retweet: repostedTweet && Object.keys(repostedTweet).length ? 'yes' : 'no',
    retweeted_user: repostedTweet && Object.keys(repostedTweet).length ? py_get(py_get(userReposted, 'core', {}), 'screen_name') : '',
    is_quote_tweet: (quotedTweet && Object.keys(quotedTweet).length) || quoteLink ? 'yes' : 'no',
    quote_tweet_id: quoteTweetId,
    quote_author: quoteAuthor,
    quote_body: quoteAvailable ? get_full_text(quotedTweet) : '',
    quote_images: quotedMedia[0].join(','),
    quote_videos: quotedMedia[1].join(','),
    is_quote_withheld: quotedTweet && !quoteAvailable ? 'yes' : 'no',
    is_reply: String(py_get(py_get(tweet, 'legacy', {}), 'conversation_id_str')) !== tweetId ? 'yes' : 'no',
    replied_author: userReplied && py_get(userReplied, 'core', {}).screen_name ? py_get(userReplied, 'core', {}).screen_name : '',
    is_withheld: '',
    hashtags: hashtagEntities.map(h => h.text).join(','),
    urls: urlEntities.map(u => u.expanded_url || u.display_url || u.url).join(','),
    images: tweetMedia[0].join(','),
    videos: tweetMedia[1].join(','),
    mentions: mentionEntities.map(m => m.screen_name).join(','),
    long_lat: py_get(tweet, 'place') ? get_centroid(py_get(py_get(tweet, 'place', {}), 'bounding_box', {}.coordinates)) : '',
    place_name: py_get(tweet, 'place') ? py_get(tweet, 'place', {}).full_name : '',
  };
}

function map_user(userResult) {
  if (typeof userResult !== 'object' || userResult === null) {
    userResult = {};
  }
  const core = py_get(userResult, 'core', {});
  const legacy = py_get(userResult, 'legacy', {});
  const avatar = py_get(userResult, 'avatar', {});
  const banner = py_get(userResult, 'banner', {});
  const counts = py_get(userResult, 'relationship_counts', {});
  const profileBio = py_get(userResult, 'profile_bio', {});
  const location = py_get(userResult, 'location', {});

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
    followers: first(counts.followers, legacy.followers_count),
    following: first(counts.following, legacy.friends_count),
    bio: first(profileBio.description, legacy.description),
    location: first(location.location, legacy.location),
  };
}

function get_note_result(tweet) {
  const note = py_get(tweet, 'note_tweet', {});
  return py_get(py_get(note, 'note_tweet_results', {}), 'result', {});
}

function get_full_text(tweet) {
  const text = py_get(py_get(tweet, 'details', {}), 'full_text', '') || py_get(py_get(tweet, 'legacy', {}), 'full_text', '');
  const noteText = py_get(get_note_result(tweet), 'text', '');
  return [...noteText].length > [...text].length ? noteText : text;
}

function get_entities(tweet) {
  const entities = py_get(py_get(tweet, 'legacy', {}), 'entities', {});
  const note = get_note_result(tweet);
  const noteEntities = py_get(note, 'entity_set');
  if (!noteEntities) return entities;
  if ([...py_get(note, 'text', '')].length <= [...py_get(py_get(tweet, 'legacy', {}), 'full_text', '')].length) {
    return entities;
  }
  const combined = { ...noteEntities };
  if (entities.media) {
    combined.media = entities.media;
  }
  return combined;
}

function get_media(tweet) {
  const images = [];
  const videos = [];
  const legacy = py_get(tweet, 'legacy', {});
  const mediaItems = [];
  const ext = py_get(legacy, 'extended_entities', {});
  if (Array.isArray(ext.media)) mediaItems.push(...ext.media);
  const ent = py_get(legacy, 'entities', {});
  if (Array.isArray(ent.media)) mediaItems.push(...ent.media);
  const extra = py_get(tweet, 'media_entities2', []);
  if (Array.isArray(extra)) mediaItems.push(...extra);

  for (const media of mediaItems) {
    if (!media.media_url_https) continue;
    images.push(media.media_url_https);
    if (media.type !== 'video' && media.type !== 'animated_gif') continue;
    const variants = (py_get(media, 'video_info', {})).variants || [];
    const videoVariants = variants.filter(v => (v.content_type || '').startsWith('video/'));
    if (videoVariants.length) {
      videoVariants.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      videos.push(videoVariants[0].url);
    }
  }
  return [Array.from(new Set(images)), Array.from(new Set(videos))];
}

function _screen_name_from_url(url) {
  if (typeof url !== 'string') return '';
  const m = url.match(/^https?:\/\/(?:x|twitter)\.com\/([^/]+)\/status\//);
  return m ? m[1] : '';
}

function _screen_name_from_media(legacyObj) {
  if (typeof legacyObj !== 'object' || legacyObj === null) return '';
  for (const container of ['extended_entities', 'entities']) {
    const mediaArr = py_get(legacyObj, container, {}).media || [];
    for (const m of mediaArr) {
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
    if (!ring || ring.length < 2 || !ring[0] || !ring[1]) return '';
    const lon = String(Number(((ring[0][0] + ring[1][0]) / 2).toFixed(6)));
    const lat = String(Number(((ring[0][1] + ring[1][1]) / 2).toFixed(6)));
    return `${lon},${lat}`;
  } catch (e) {
    return '';
  }
}

export function map_item(item) {
  // Determine which mapping function to use based on the shape of the item
  if (py_get(item, 'rest_id') && py_get(item, 'details')) {
    return new MappedItem(map_item_modern2026(item));
  }
  if (py_get(item, 'rest_id')) {
    return new MappedItem(map_item_modern(item));
  }
  if (py_get(item, 'type') === 'adaptive') {
    return new MappedItem(map_item_legacy(item));
  }
  throw new MapItemException('Unrecognised tweet format');
}
// === end auto-generated ===
