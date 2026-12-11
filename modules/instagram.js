export const MODULE_NAME = 'Instagram (posts & reels)';
export const DOMAIN = 'instagram.com';
export const TOOLTIP = 'For Instagram, some reel collection pages do not include video links or captions; these are updated when you navigate to the individual reel page to add the missing data.';

export function capture(response, source_platform_url, source_url) {
    let domain = source_platform_url.split("/")[2].toLowerCase().replace(/^www\./, '');

    if (!["instagram.com"].includes(domain)) {
        return [];
    }

    const debug_logs = true;
    // Instagram serves both a page's real content AND content it prefetches but
    // never displays over the same /graphql/query endpoint. Nothing in the
    // response distinguishes them - only which view is open does. So a view
    // must be listed here for its /graphql/query responses to be kept.
    //
    // I decided on an allowlist: omissions fail silently and we get an issue
    // on GH. Extra posts collected but should not be is a harder thing to 
    // expect users to notice and report (and muddies their data). I'd rather
    // the first.
    //
    // Adding a view is therefore cheap and safe; omitting one is a bug, but a
    // visible one. Add a view here after verifying that view's own posts
    // arriving on /graphql/query
    const views_serving_own_posts = [
        "frontpage",      // verified 2026-08: 20 posts captured, 0 missed
        "explore",        // verified 2026-08: 74 posts captured, 0 missed
        "location",       // verified 2026-08: 16 posts captured, 0 missed
        "search",         // verified 2026-08: 122 posts captured, 0 missed
        "user_posts",     // verified 2026-08: 62 posts captured, 0 missed
        "user_reels",     // verified 2026-08: 61 posts captured, 0 missed
        "user_tagged",    // verified 2026-08: 48 posts
        "user_reposts",   // verified 2026-08
    ]

    // determine what part of instagram we're working in
    const path = new URL(source_platform_url).pathname.split('/').filter(Boolean);
    const source_url_path = new URL(source_url).pathname.split('/').filter(Boolean);
    let view = "";
    if (["logging_client_events"].includes(source_url_path[0])) {
        // background requests for logging
        //if (debug_logs) console.log('ignoring background request ' + source_url);
        return [];
    } else if (path.length === 0) {
        /// www.instagram.com, no sub URL
        view = "frontpage";
    } else if (["direct", "account", "directory", "lite", "legal" ].includes(path[0])) {
        // not post listings but misc instagram views/pages
        // direct = messages; could be interesting in some cases (e.g. researcher sending themselves specific reels)
        if (debug_logs) console.log('ignoring misc url ' + source_url);
        return [];
    } else if (["static_resources"].includes(path[0])) {
        // static resources (e.g. for the web interface), not actual content
        if (debug_logs) console.log('ignoring static resource ' + source_url);
        return [];
    } else if (source_url.indexOf('injected_story_units') >= 0) {
        // injected ads (this URL appears on many ad blocklists!)
        // might enable if we decide to also capture ads? but not clear where these actually show up in the
        // interface...
        if (debug_logs) console.log('ignoring ads from ' + source_url);
        return [];
    } else if (path[0] === "explore") {
        view = "explore";
        if (path[1] === "locations") {
            view = "location";
        } else if (path[1] === "search") {
            // hashtag, location view
            view = "search";
        }
    } else if (path[0] === "popular") {
        // "popular" page 2026-2-24 adds tags or locations after i.e. /popular/TAG
        view = "popular";
    } else if (path[0] === "reels") {
        // reels explore page
        view = "reels";
        // NOTE: https://www.instagram/reels routes to a random reel (e.g. https://www.instagram.com/reels/DR1BchxgSxf/)
        // This makes it difficult to distinguish between single reel pages and the reels explore page (though single reel pages are captured below)
        if (path.length > 1 && path[1] === "audio") {
            // reels shared audio page
            view = "reels_audio";
        }
    } else if (path[0] === "stories") {
        if (path.length > 1 && path[1] === "highlights") {
            // User highlight reels
            // e.g. https://www.instagram.com/stories/highlights/numeric_highlight_code
            view = "highlight_reels";
            // These objects are NOT complete reels; the "code" field is misleading (would connect to a different reel if used in URL)
            // Can find real reel code in "store_feed_media" under "media_code", but the object is missing virtually everything else
            // skipping as of 2026-jan-29; would need special handling
        } else {
            // 2026-2-5 stories explore page (https://www.instagram.com/stories/) does not exist
            return [];
        }
    } else if (path[0] === "reel") {
        // single reel
        // EFFECTIVELY DEAD as of 2026-08-26: Instagram redirects /reel/<code>/
        // to /reels/<code>/, so web navigation never lands here and this branch
        // does not fire. Kept because share links still use this form and the
        // redirect could be dropped again at any point.
        view = "single_reel";
    } else if (path[0] === "p") {
        // single post page
        view = "single_post";

        // Assuming we caught everything else above, these should be user pages
    } else if (path.length == 1) {
        // user profile page w/ posts
        // e.g. https://www.instagram.com/username/
        view = "user_posts";
    } else if (path.length > 1) {
        // Additional user pages with different content (e.g. tagged posts, reels, etc.)
        if (path[1] === "tagged") {
            // user tagged posts page (e.g. https://www.instagram.com/user/tagged/)
            view = "user_tagged";
        } else if (path[1] === "reels") {
            // user reels page (e.g. https://www.instagram.com/username/reels/)
            view = "user_reels";
        } else if (path[1] === "reposts") {
            // user reposts page (e.g. https://www.instagram.com/username/reposts/)
            view = "user_reposts";
        } else if (path[1] === "saved") {
            // user saved posts page (e.g. https://www.instagram.com/username/saved/)
            view = "user_saved";
        } else if (path[1] === "p") {
            // single post page with extra path element (e.g. https://www.instagram.com/username/p/postcode/)
            view = "single_post";
        } else if (path[1] === "reel") {
            // single reel page with extra path element (e.g. https://www.instagram.com/username/reel/reelcode/)
            view = "single_reel";
        } else {
            // some other page; may not be user (path[0] could be new content type)
            view = "unknown";
            console.log('Unknown page type', path, 'for url', source_platform_url);
        }
    }
    //console.log(view + ' view for ' + source_platform_url + ' from ' + source_url);

    // A URL that names one specific reel should yield that reel and nothing
    // else. Two things make this necessary:
    //
    //  - /reel/<code>/ AND /reels/ redirects to /reels/<code>/, so opening a 
    //    either lands on the reels feed rather than a single-item page;
    //  - the page it lands on embeds the NEXT queued reel alongside the one
    //    that was asked for, so a share link otherwise collects two posts.
    //
    // Going to a URL for one post and collecting more than that post is the
    // thing this avoids. NOTE: this also caps the browsing case at one reel per
    // response should "reels" ever be added to the allowlist above!
    let requested_reel = null;
    if (path[0] === "reel" && path[1]) {
        requested_reel = path[1];
    } else if (path[0] === "reels" && path[1] && path[1] !== "audio") {
        requested_reel = path[1];
    }

    // Views not on the list above have their /graphql/query responses dropped as
    // presumed prefetch. If a view collects nothing when the page clearly shows
    // posts, this is the first place to look - and the fix is to record it and
    // add it above, not to widen the condition.
    if (!(views_serving_own_posts.includes(view))
        && (source_url.endsWith('graphql') || source_url.endsWith('graphql/query'))) {

        if (debug_logs) console.log('ignoring pre-cache ' + source_url + ' from ' + source_platform_url);
        return [];
    }

    if (source_url.indexOf("/api/v1/discover/web/explore_grid/") >= 0) {
        // Preload explorer content
        // Not used on search or location explorer pages
        // ✔️ confirmed working as of 2026-2-5
        if (view !== "explore") {
            if (debug_logs) console.log('ignoring pre-cache ' + source_url);
            return [];
        }
    }

    let datas = [];
    let response_is_json = false;
    try {
        // some responses have this prefix that needs to be removed before parsing
        // e.g. /api/vi1/clips/music/...
        if (response.startsWith("for (;;);")) {
            response = response.slice("for (;;);".length);
        }
        // if it's JSON already, just parse it
        datas.push(JSON.parse(response));
        response_is_json = true;
    } catch {
        // data can be embedded in the HTML in these JavaScript statements
        // - single post pages (e.g. https://www.instagram.com/p/C1hWCZLPQ9T/)
        // - single reel pages (e.g. https://www.instagram.com/reel/C1hWCZLPQ9T/)
        //   ✔️ confirmed working as of 2026-2-5

        // Extract any embedded JSON fragments using shared helper
        try {
            datas.push(...(extractEmbeddedInstagramJSON(response) || []));
        } catch (e) {
            // ignore
            console.log(e);
            return [];
        }
    }

    if (datas.length === 0) {
        // console.log('no datas for ' + source_url);
        return [];
    } else if (datas.length === 1 && 'lightspeed_web_request_for_igd' in datas[0] && source_url.endsWith('graphql')) {
        // this is one of those background requests
        // console.log('ignoring background request ' + source_url);
        datas = [];
    }

    let possible_item_lists = ["items", "edges", "repost_grid_items", "medias", "feed_items", "fill_items", "two_by_two_item"];
    let edges = [];

    // find edge lists in the extracted JSON data
    // these are basically any property with a name as defined above
    // since instagram has all kinds of API responses a generic approach
    // works best
    let traverse = function (obj) {
        for (let property in obj) {
            if (!obj.hasOwnProperty(property)) {
                // not actually a property
                continue;
            }
            // Handle frontpage and filter our background requests for it
            if (property === "xdt_api__v1__feed__timeline__connection") {
                if (["frontpage"].includes(view)) {
                    // - posts in personal feed without adds (i.e. https://instagram.com)
                    //   ✔️ confirmed working 2026-feb-5
                    if (debug_logs) console.log('processing timeline edges from ' + source_url);
                    edges.push(...obj[property]["edges"].filter(edge => "node" in edge).map(edge => edge["node"]).map(edge => {
                        // this ensures suggested posts are also included
                        if(edge['media'] === null && edge['explore_story'] && edge['explore_story']['media']) {
                            return edge['explore_story'];
                        } else {
                            return edge;
                        }
                    }).filter(node => {
                        return "media" in node
                            && node["media"] !== null
                            && "id" in node["media"]
                            && "user" in node["media"]
                            && !!node["media"]["user"]
                    }).map(node => node["media"]));
                    return;
                } else {
                    // this is a background request for the personal feed
                    if (debug_logs) console.log('ignoring background feed request ' + source_platform_url);
                    return;
                }

                // Handle most other pages with generic item list parsing to verify post/reels
            } else if (possible_item_lists.includes(property)) {
                if (Array.isArray(obj[property]) && obj[property].length === 0) {
                    // empty list
                    continue;
                }

                let items;
                if (property === "edges" || property === "repost_grid_items") {
                    // `edges` lists have [{node: {media: {...}}}, ...] format
                    // or [{node: {...}}, ...] format

                    // Normalize edges to node objects
                    const nodes = (obj[property] || []).map(entry => entry && (entry.node || entry));

                    // If nodes contain a `media` property, extract those media objects
                    const hasOwn = Object.prototype.hasOwnProperty;
                    const medias = nodes
                        .map(n => n && hasOwn.call(n, 'media') && n.media ? n.media : null)
                        .filter(Boolean);

                    if (medias.length > 0) {
                        if (debug_logs) console.log('processing edges list (w/ media) from ' + source_url);
                        // Reels page e.g. https://www.instagram.com/reels/
                        // ✔️ confirmed working 2026-feb-5
                        // User reels page e.g. https://www.instagram.com/joshokeefeofficial/reels/
                        // ✔️ confirmed working 2026-feb-5
                        // Single reel page e.g. https://www.instagram.com/reels/DOgYE8ZjSBH/
                        // ✔️ confirmed working 2026-feb-5
                        // Single post page e.g. https://www.instagram.com/p/DUWPxaxD5BU/
                        // ✔️ confirmed working 2026-feb-5
                        // User reposts page e.g. https://www.instagram.com/username/reposts/
                        // ✔️ confirmed working 2026-feb-5
                        items = medias;
                    } else {
                        // If nodes themselves look like media objects (have id & media_type), use them
                        // Partial reels may use __typename: "XIGPolarisVideoMedia" e.g. on /popular/ taged view
                        const nodeMediaLike = nodes.filter(n => n && 'id' in n && ('media_type' in n || ('__typename' in n && ["XIGPolarisVideoMedia", "XIGPolarisImageMedia"].includes(n.__typename))));
                        if (nodeMediaLike.length > 0) {
                            if (debug_logs) console.log('processing edges list (w/o media) from ' + source_url);
                            items = nodeMediaLike;
                            // Tagged posts page e.g. https://www.instagram.com/steveo/tagged/
                            // ✔️ confirmed working 2026-feb-5
                            // Popular page e.g. https://www.instagram.com/popular/tag_name/
                            // ✔️ confirmed working 2026-feb-24
                        } else if (nodes.some(n => n && Array.isArray(n.items))) {
                            // Some responses nest media inside grid-unit nodes one level deeper:
                            // edges[].node.items[] (e.g. __typename "XDTTopSerpMediaGridUnit")
                            // Search top results page e.g. https://www.instagram.com/explore/search/keyword/?q=...
                            if (debug_logs) console.log('processing edges list (w/ nested grid items) from ' + source_url);
                            items = nodes.flatMap(n => (n && Array.isArray(n.items)) ? n.items : []);
                        } else {
                            // fallback to original property
                            items = obj[property];
                        }
                    }





                } else if (property === "medias" || property === "fill_items") {
                    // Can be background loaded on various pages
                    if (["explore", "search"].includes(view)) {
                        // - posts on explore pages for specific tags (e.g. https://www.instagram.com/explore)
                        // ✔️ confirmed working as of 2026-feb-5
                        // - posts on explore pages for specific tags (e.g. https://www.instagram.com/explore/tags/blessed/)
                        // ✔️ confirmed working as of 2026-feb-5
                        if (debug_logs) console.log('processing medias/fill_items list from ' + source_url);
                        items = obj[property].flatMap(wrapper => {
                            if (!wrapper || typeof wrapper !== "object") {
                                return [];
                            }
                            const found = [];
                            if (wrapper["media"]) {
                                found.push(wrapper["media"]);
                            }
                            // The explore grid mixes a reels tray in among the
                            // ordinary tiles. Those wrappers carry no `media` of
                            // their own - the reels sit under `clips.items[]`,
                            // each with its own media
                            const clips = wrapper["clips"];
                            if (clips && Array.isArray(clips["items"])) {
                                found.push(...clips["items"]
                                    .map(clip => clip && clip["media"])
                                    .filter(Boolean));
                            }
                            return found;
                        });
                    } else {
                        if (debug_logs) console.log('ignoring background medias/fill_items from ' + source_url);
                        continue;
                    }
                } else if (property === "feed_items") {
                    if (debug_logs) console.log('processing feed_items list from ' + source_url);
                    items = obj[property].map(media => media["media_or_ad"]);
                } else if (property === "items" && obj[property].length === obj[property].filter(i => 'media' in i).length) {

                    if (view === "explore" || ['api/v1/clips/music/', "api/v1/feed/saved/"].some(endpoint => source_url.indexOf(endpoint) >= 0)) {
                        // - posts on explore pages for sounds (e.g. https://www.instagram.com/reels/audio/290315579897542/)
                        //   ✔️ confirmed working as of 2026-feb-5
                        // User saved posts page (e.g. https://www.instagram.com/username/saved/)
                        //   ✔️ confirmed working as of 2026-feb-5
                        // Explore page reels are loaded here
                        // ✔️ confirmed working as of 2026-feb-5
                        // Note: this loads reels via explorer, but can load both posts and reels e.g. in saved posts
                        if (debug_logs) console.log('processing explore items list with media property from ' + source_url);
                        items =  obj[property].map(media => media["media"]);
                    } else {
                        if (debug_logs) console.log('ignoring background items with media property from ' + source_url);
                        continue;
                    }
                } else if (property === "two_by_two_item") {
                    if (debug_logs) console.log('processing two_by_two_item list from ' + source_url);
                    // highlighted (4x size) items on e.g. tag overview page
                    items = [obj[property]['channel']['media']]
                } else {
                    // Single reel popup e.g. https://www.instagram.com/reel/CsBfqYvuMg0/
                    // ✔️ confirmed working 2026-feb-5
                    if (debug_logs) console.log('processing generic items list from ' + source_url);
                    items = obj[property];
                }

                // simple item lists
                // this could be more robust...
                if (items) {
                    edges.push(...items.filter(item => {
                        return (
                            item
                            && "id" in item
                            && ("media_type" in item || ("__typename" in item && ["XIGPolarisVideoMedia", "XIGPolarisImageMedia"].includes(item.__typename)))
                            && "user" in item
                            // && "caption" in item (partial reels may not have captions)
                            // ensure post/reel is "seen" (if that info is available)
                            && ("is_seen" in item ? item["is_seen"] !== false : true)
                            // these next two are ads, which are not actually shown in the feed but still loaded in the
                            // background
                            && !("product_type" in item && item["product_type"] === "ad")
                            && !("link" in item && item["link"] && item["link"].startsWith('https://www.facebook.com/ads/'))
                        );
                    }));
                }

            } else if (["xdt_api__v1__feed__user_timeline_graphql_connection", "xdt_location_get_web_info_tab"].includes(property)) {
                // - posts on user pages (e.g. https://www.instagram.com/ogata.yoshiyuki/)
                //   ✔️ confirmed working as of 2026-feb-5
                // - posts on explore pages for locations (e.g. https://www.instagram.com/explore/locations/238875664/switzerland/)
                //   ✔️ confirmed working as of 2026-feb-5
                if (debug_logs) console.log('processing user timeline edges from ' + source_url);
                edges.push(...obj[property]["edges"].filter(edge => "node" in edge).map(edge => edge["node"]).filter(node => {
                    return node !== null
                        && "id" in node
                        && "user" in node
                        && !!node["user"]
                        // these next two are ads, which are not actually shown in the feed but still loaded in the
                        // background
                        && (!("product type" in node ) || node["product_type"] !== "ad")
                        && (!("ad_action" in node) || node["ad_action"] === null)
                        && (!("link" in node) || !node["link"] || !node["link"].startsWith('https://www.facebook.com/ads/'))
                }));
            } else if (typeof (obj[property]) === "object") {
                traverse(obj[property]);
            }
        }
    }


    for (const data of datas) {
        if (data) {
            traverse(data);
        }
    }

    if (edges.length === 0) {
        // console.log('no edges for ' + source_url);
        // console.log(datas);
        return [];
    }

    let partial_count = 0;
    // Add custom fields
    const enriched = edges.map(edge => {
        // mark partial objects (missing caption or video_versions)
        if (debug_logs) console.log('processing post/reel id ' + edge.code);

        // These are partial reel objects from user/audio/and other pages
        if (!('caption' in edge) || !('video_versions' in edge) || !('media_type' in edge)) {
            edge = Object.assign({}, edge, {
                _zs_partial: true
            });
            partial_count++;
        } else {
            edge = Object.assign({}, edge, {
                _zs_partial: false
            });
        }

        edge = Object.assign({}, edge, {
            _zs_instagram_view: view,
            _zs_html_embedded_json: !response_is_json
        });

        return edge;
    });

    if (debug_logs) console.log(view + ' got ' + edges.length + ' (partial: ' + partial_count + ') via ' + source_url)
    // generic ad filter...
    let collected = enriched.filter(edge => edge["product_type"] !== "ad");

    // See `requested_reel` above: a URL naming one reel yields only that reel.
    if (requested_reel) {
        collected = collected.filter(edge => edge["code"] === requested_reel);
    }

    return collected;
}

export function overwrite_partial(incoming_item, existing_item) {
    // Return true if incoming item should replace existing; false otherwise.
    // Compare partial vs full: upgrade partial to full; don't downgrade full to partial.
    if (!existing_item || !existing_item.data) {
        return false;
    }

    const existing_partial = existing_item.data._zs_partial === true;
    const incoming_partial = incoming_item && incoming_item._zs_partial === true;

    // Upgrade: partial → full
    if (existing_partial && !incoming_partial) {
        return true;
    }

    // Downgrade protection: full → partial
    if (!existing_partial && incoming_partial) {
        return false;
    }

    // No opinion on same completeness level
    return false;
}
// Helper to extract embedded Instagram JSON data from HTML responses
function extractEmbeddedInstagramJSON(response) {
    const datas = [];

    let js_prefixes = [
        "{\"require\":[[\"ScheduledServerJS\",\"handle\",null,[{\"__bbox\":{\"require\":[[\"RelayPrefetchedStreamCache\",\"next\",[],[",
        // Explorer embedded JSON has a different prefix
        "{\"require\":[[\"ScheduledServerJS\",\"handle\",null,[{\"__bbox\":{\"require\":[[\"PolarisQueryPreloaderCache\",\"add\",[],["
    ];

    let prefix;
    while (js_prefixes.length > 0) {
        prefix = js_prefixes.shift();

        // we go through the response line by line, because prefixes may
        // occur multiple times but always on a single line
        for (const line of response.split("\n")) {
            if (line.indexOf(prefix) === -1) {
                // prefix not found
                continue;
            }

            let json_bit = line.split(prefix.slice(0, -1))[1].split('</script>')[0].trim();
            if (json_bit.endsWith(';')) {
                json_bit = json_bit.substring(0, json_bit.length - 1);
            }

            if (json_bit.indexOf('adp_PolarisDesktopPostPageRelatedMediaGrid') >= 0) {
                // 'related posts', this is never what we are looking for
                continue;
            }

            if (prefix.indexOf("additionalDataLoaded") !== -1) {
                // remove trailing )
                json_bit = json_bit.slice(0, -1);
            } else if (js_prefixes.length === 0) {
                // last prefix has some special handling in upstream code
                json_bit = json_bit.split(']]}}')[0];
            }

            json_bit = json_bit.split('],["CometResourceScheduler"')[0];

            try {
                let extracted_json = JSON.parse(json_bit);
                // Explorer embedded JSON is wrapped differently
                function _traverse_parsed_json(obj) {
                    for (let property in obj) {
                        if (!obj.hasOwnProperty(property)) {
                            // not actually a property
                            continue;
                        }
                        if (property === "result" && "response" in obj[property]) {
                            try {
                                return JSON.parse(obj[property]["response"]);
                            } catch (e) {
                                console.log('Instagram JSON parse error in explorer wrapper');
                                console.log(obj[property]["response"]);
                            }
                        } else if (typeof (obj[property]) === "object") {
                            const res = _traverse_parsed_json(obj[property]);
                            if (res !== null) return res;
                        } else {
                            // not an object, can't contain the explorer JSON
                            continue;
                        }
                    }
                    return null;
                }
                const explorer_json = _traverse_parsed_json(extracted_json);
                if (explorer_json !== null) {
                    datas.push(explorer_json);
                } else {
                    datas.push(JSON.parse(json_bit));
                }
            } catch (e) {
                console.log('Instagram JSON parse error');
                console.log(json_bit);
            }
        }
    }

    return datas;
}

// === auto-generated by 4cat map_item sync — BLOCK REPLACED AUTOMATICALLY ===
// (regenerated from datasources/instagram/search_instagram.py)
const MEDIA_TYPE_PHOTO = 1;

const MEDIA_TYPE_VIDEO = 2;

const MEDIA_TYPE_CAROUSEL = 8;

// Python's \s spelled out: JavaScript's \s also matches \ufeff, and misses \x1c-\x1f and \x85
// eslint-disable-next-line no-control-regex -- \x1c-\x1f are whitespace to Python
const HASHTAG_REGEX = /#([^\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000!@#$%ˆ&*()_+{}:\"|<>?\[\];',.\/`~'‘’]+)/g;

function extract_hashtags(caption) {
    if (caption instanceof MissingMappedField) {
        return '';
    }
    const matches = [...caption.matchAll(HASHTAG_REGEX)];
    return matches.map(m => m[1]).join(',');
}

function extract_timestamp(post_id) {
    const instagram_epoch = 1314220021;
    const pid = BigInt(post_id);
    // shift right by 23 bits (64-41)
    const shifted = pid >> BigInt(23);
    const embedded = Number(shifted) / 1000;
    // Python's round() takes a half to the even neighbour, Math.round() always up
    const timestamp = instagram_epoch + embedded;
    const rounded = Math.round(timestamp);
    return (rounded - timestamp === 0.5 && rounded % 2 !== 0) ? rounded - 1 : rounded;
}

function get_author(node) {
    const user = py_get(node, 'user', {});
    const owner = py_get(node, 'owner', {});
    if (user && user.username && owner && owner.username && user.username !== owner.username) {
        throw new MapItemException('Unable to parse item: different user and owner');
    }
    const author = { ...owner };
    for (const key in user) {
        if (Object.prototype.hasOwnProperty.call(user, key) && user[key] != null) {
            author[key] = user[key];
        }
    }
    return author;
}

function get_author_id(node, author) {
    const author_id = author.id || author.pk;
    if (author_id) {
        return author_id;
    }
    const item_id = py_get(node, 'id', null);
    if (typeof item_id === 'string' && item_id.includes('_')) {
        return item_id.split('_')[1];
    }
    return new MissingMappedField('');
}

function get_value_or_missing(node, key, defaultValue) {
    const value = value_or_missing(node, key, defaultValue);
    return (value === null) ? new MissingMappedField(defaultValue) : value;
}

function get_image_url(candidates) {
    if (!Array.isArray(candidates)) {
        return '';
    }
    for (const candidate of candidates) {
        if (candidate && typeof candidate === 'object' && candidate.url) {
            return candidate.url;
        }
    }
    return '';
}

function parse_polaris_item(node) {
    const partial_item = py_get(node, '_zs_partial', false);
    let collected_at = new MissingMappedField(0);
    let unix_at = new MissingMappedField(0);
    const caption = ('caption' in node) ? (node.caption && node.caption.text ? node.caption.text : '') : new MissingMappedField('');

    if ('pk' in node) {
        unix_at = extract_timestamp(py_get(node, 'pk'));
        collected_at = formatUtcTimestamp(unix_at);
    }

    const author = get_author(node);
    const is_verified = (author.is_verified === undefined || author.is_verified === null) ? new MissingMappedField(false) : Boolean(author.is_verified);

    const type_map = { 'XIGPolarisPhotoMedia': 'photo', 'XIGPolarisVideoMedia': 'video' };
    const media_type = type_map[py_get(node, '__typename')] || 'unknown';
    const num_media = (py_get(node, '__typename') !== 'XIGPolarisCarouselMedia') ? 1 : (Array.isArray(py_get(node, 'carousel_media')) ? py_get(node, 'carousel_media').length : 0);

    const display_urls = get_value_or_missing(node, 'display_uri', '');
    const video_versions = py_get(node, 'video_versions') || [];
    let media_urls;
    if (video_versions.length && typeof video_versions[0] === 'object') {
        media_urls = get_value_or_missing(video_versions[0], 'url', '');
    } else {
        media_urls = new MissingMappedField('');
    }

    return {
        collected_from_url: readable_url(py_get(py_get(node, '__import_meta', {}), 'source_platform_url', '')),
        collected_from_view: py_get(node, '_zs_instagram_view', ''),
        partial_item: partial_item,
        id: py_get(node, 'code'),
        timestamp: collected_at,
        thread_id: py_get(node, 'code'),
        parent_id: py_get(node, 'code'),
        url: 'https://www.instagram.com/p/' + py_get(node, 'code'),
        body: caption,
        author_id: get_author_id(node, author),
        author: get_value_or_missing(author, 'username', ''),
        author_fullname: get_value_or_missing(author, 'full_name', ''),
        verified: is_verified,
        author_avatar_url: get_value_or_missing(author, 'profile_pic_url', ''),
        coauthors: new MissingMappedField(''),
        coauthor_fullnames: new MissingMappedField(''),
        coauthor_ids: new MissingMappedField(''),
        media_type: media_type,
        num_media: num_media,
        image_urls: display_urls,
        media_urls: media_urls,
        hashtags: extract_hashtags(caption),
        usertags: new MissingMappedField(''),
        play_count: get_value_or_missing(node, 'play_count', -1),
        likes_hidden: new MissingMappedField(''),
        num_likes: new MissingMappedField(-1),
        num_comments: new MissingMappedField(-1),
        location_name: new MissingMappedField(''),
        location_id: new MissingMappedField(''),
        location_latlong: new MissingMappedField(''),
        location_city: new MissingMappedField(''),
        unix_timestamp: unix_at,
        missing_media: null
    };
}

function parse_graph_item(node) {
    let caption;
    try {
        caption = node.edge_media_to_caption.edges[0].node.text;
    } catch (e) {
        caption = new MissingMappedField('');
    }
    const num_media = (py_get(node, '__typename') !== 'GraphSidecar') ? 1 : (Array.isArray(py_get(node, 'edge_sidecar_to_children', {}).edges) ? py_get(node, 'edge_sidecar_to_children').edges.length : 0);

    let media_node;
    if (py_get(node, '__typename') === 'GraphSidecar') {
        media_node = py_get(node, 'edge_sidecar_to_children').edges[0].node;
    } else {
        media_node = node;
    }
    let media_url = '';
    if (media_node.__typename === 'GraphVideo') {
        media_url = py_get(media_node, 'video_url', '');
    } else if (media_node.__typename === 'GraphImage') {
        const resources = py_get(media_node, 'display_resources', py_get(media_node, 'thumbnail_resources', []));
        if (Array.isArray(resources) && resources.length) {
            const last = resources[resources.length - 1];
            media_url = py_get(last, 'src', '');
        } else {
            media_url = py_get(media_node, 'display_url', '');
        }
    } else {
        media_url = py_get(media_node, 'display_url', '');
    }

    const type_map = { 'GraphSidecar': 'photo', 'GraphVideo': 'video' };
    let media_type;
    if (py_get(node, '__typename') !== 'GraphSidecar') {
        media_type = type_map[py_get(node, '__typename')] || 'unknown';
    } else {
        const mediaTypesSet = new Set();
        for (const edge of py_get(node, 'edge_sidecar_to_children').edges) {
            mediaTypesSet.add(edge.node.__typename);
        }
        if (mediaTypesSet.size > 1) {
            media_type = 'mixed';
        } else {
            const single = mediaTypesSet.values().next().value;
            media_type = type_map[single] || 'unknown';
        }
    }

    const location = { name: '', latlong: '', city: '', location_id: '' };
    // an empty object counts as no location, as it does in Python
    if (node.location && Object.keys(node.location).length) {
        location.name = py_get(node.location, 'name');
        location.location_id = py_get(node.location, 'pk');
        if (node.location.lat) {
            location.latlong = `${node.location.lat},${node.location.lng}`;
        }
        location.city = py_get(node.location, 'city');
    }
    const no_likes = Boolean(node.like_and_view_counts_disabled);
    const author = get_author(node);
    let play_count;
    if (node.view_count != null) {
        play_count = node.view_count;
    } else if (node.play_count != null) {
        play_count = node.play_count;
    } else {
        play_count = new MissingMappedField(-1);
    }

    return {
        id: py_get(node, 'shortcode'),
        collected_from_url: readable_url(py_get(py_get(node, '__import_meta', {}), 'source_platform_url', '')),
        collected_from_view: get_value_or_missing(node, '_zs_instagram_view', ''),
        partial_item: get_value_or_missing(node, '_zs_partial', ''),
        timestamp: formatUtcTimestamp(py_get(node, 'taken_at_timestamp')),
        thread_id: py_get(node, 'shortcode'),
        parent_id: py_get(node, 'shortcode'),
        url: 'https://www.instagram.com/p/' + py_get(node, 'shortcode'),
        body: caption,
        author_id: get_author_id(node, author),
        author: get_value_or_missing(author, 'username', ''),
        author_fullname: get_value_or_missing(author, 'full_name', ''),
        verified: Boolean(author.is_verified),
        author_avatar_url: get_value_or_missing(author, 'profile_pic_url', ''),
        coauthors: new MissingMappedField(''),
        coauthor_fullnames: new MissingMappedField(''),
        coauthor_ids: new MissingMappedField(''),
        media_type: media_type,
        num_media: num_media,
        image_urls: py_get(node, 'display_url', ''),
        media_urls: media_url,
        hashtags: extract_hashtags(caption),
        usertags: (node.edge_media_to_tagged_user && node.edge_media_to_tagged_user.edges || []).map(tagged => tagged.node.user.username).join(','),
        play_count: play_count,
        likes_hidden: no_likes ? 'yes' : 'no',
        num_likes: no_likes ? new MissingMappedField(-1) : get_value_or_missing(py_get(node, 'edge_media_preview_like', {}), 'count', -1),
        num_comments: get_value_or_missing(py_get(node, 'edge_media_preview_comment', {}), 'count', -1),
        location_name: location.name,
        location_id: location.location_id,
        location_latlong: location.latlong,
        location_city: location.city,
        unix_timestamp: py_get(node, 'taken_at_timestamp'),
        missing_media: null
    };
}

function parse_itemlist_item(node) {
    const code = py_get(node, 'code');
    if (!code) {
        throw new MapItemException('Unable to parse item: no post code to identify the post by');
    }
    const caption = ('caption' in node) ? (node.caption && node.caption.text ? node.caption.text : '') : new MissingMappedField('');

    const display_urls = [];
    const media_urls = [];
    let missing_media = null;
    const type_map = { [MEDIA_TYPE_PHOTO]: 'photo', [MEDIA_TYPE_VIDEO]: 'video' };
    const media_types = new Set();

    const carousel_media = py_get(node, 'carousel_media') || [];
    let num_media;
    if (py_get(node, 'media_type') === MEDIA_TYPE_CAROUSEL) {
        num_media = carousel_media.length || py_get(node, 'carousel_media_count') || 1;
    } else {
        num_media = 1;
    }
    const media_nodes = carousel_media.length ? carousel_media : [node];

    for (const media_node of media_nodes) {
        const thumbnail_url = get_image_url(py_get(py_get(media_node, 'image_versions2', {}), 'candidates'));
        const video_versions = py_get(media_node, 'video_versions') || [];
        const video_url = (video_versions.length && typeof video_versions[0] === 'object') ? py_get(video_versions[0], 'url', '') : '';
        const media_node_type = py_get(media_node, 'media_type');
        if (media_node_type === MEDIA_TYPE_VIDEO) {
            if (thumbnail_url) {
                display_urls.push(thumbnail_url);
            } else if (video_url) {
                display_urls.push(video_url);
            }
            if (video_url) {
                media_urls.push(video_url);
            } else {
                missing_media = new MissingMappedField('');
            }
        } else if (media_node_type === MEDIA_TYPE_PHOTO && thumbnail_url) {
            display_urls.push(thumbnail_url);
            media_urls.push(thumbnail_url);
        } else {
            missing_media = new MissingMappedField('');
        }
        media_types.add(type_map[media_node_type] || 'unknown');
    }
    const media_type = media_types.size > 1 ? 'mixed' : (media_types.values().next().value || 'unknown');

    let num_comments;
    if (py_get(node, 'comment_count') != null) {
        num_comments = py_get(node, 'comment_count');
    } else if (Array.isArray(py_get(node, 'comments'))) {
        num_comments = py_get(node, 'comments').length;
    } else {
        num_comments = new MissingMappedField(-1);
    }

    const location = { name: '', latlong: '', city: '', location_id: '' };
    if (py_get(node, 'location')) {
        const loc = py_get(node, 'location');
        location.name = loc.name || '';
        location.location_id = loc.pk || '';
        if (loc.lat) {
            location.latlong = `${loc.lat},${loc.lng}`;
        }
        location.city = loc.city || '';
    }

    const author = get_author(node);
    const is_verified = (author.is_verified === undefined || author.is_verified === null) ? new MissingMappedField(false) : Boolean(author.is_verified);

    const coauthors = [];
    const coauthor_fullnames = [];
    const coauthor_ids = [];
    if (Array.isArray(py_get(node, 'coauthor_producers'))) {
        for (const coauthor_node of py_get(node, 'coauthor_producers')) {
            coauthors.push(coauthor_node.username || '');
            coauthor_fullnames.push(coauthor_node.full_name || '');
            coauthor_ids.push(coauthor_node.id || '');
        }
    }
    const coauthors_str = coauthors.some(Boolean) ? coauthors.join(',') : '';
    const coauthor_fullnames_str = coauthor_fullnames.some(Boolean) ? coauthor_fullnames.join(',') : '';
    const coauthor_ids_str = coauthor_ids.some(Boolean) ? coauthor_ids.join(',') : '';

    const no_likes = Boolean(py_get(node, 'like_and_view_counts_disabled'));
    const num_likes = (no_likes || py_get(node, 'like_count') == null) ? new MissingMappedField(-1) : py_get(node, 'like_count');

    let play_count;
    if (py_get(node, 'view_count') != null) {
        play_count = py_get(node, 'view_count');
    } else if (py_get(node, 'play_count') != null) {
        play_count = py_get(node, 'play_count');
    } else {
        play_count = new MissingMappedField(-1);
    }

    let usertags = '';
    if ('usertags' in node) {
        const inTags = py_get(node.usertags, 'in') || [];
        usertags = inTags.filter(tagged => tagged && tagged.user && typeof tagged.user === 'object' && tagged.user.username).map(tagged => tagged.user.username).join(',');
    }

    let collected_at;
    let unix_at;
    if (py_get(node, 'taken_at')) {
        unix_at = py_get(node, 'taken_at');
        collected_at = formatUtcTimestamp(unix_at);
    } else {
        unix_at = extract_timestamp(py_get(node, 'pk'));
        collected_at = formatUtcTimestamp(unix_at);
    }

    return {
        collected_from_url: readable_url(py_get(py_get(node, '__import_meta', {}), 'source_platform_url', '')),
        collected_from_view: py_get(node, '_zs_instagram_view', ''),
        partial_item: py_get(node, '_zs_partial', ''),
        id: code,
        timestamp: collected_at,
        thread_id: code,
        parent_id: code,
        url: 'https://www.instagram.com/p/' + code,
        body: caption,
        author_id: get_author_id(node, author),
        author: get_value_or_missing(author, 'username', ''),
        author_fullname: get_value_or_missing(author, 'full_name', ''),
        verified: is_verified,
        author_avatar_url: get_value_or_missing(author, 'profile_pic_url', ''),
        coauthors: coauthors_str,
        coauthor_fullnames: coauthor_fullnames_str,
        coauthor_ids: coauthor_ids_str,
        media_type: media_type,
        num_media: num_media,
        image_urls: display_urls.join(','),
        media_urls: media_urls.join(','),
        hashtags: extract_hashtags(caption),
        usertags: usertags,
        play_count: play_count,
        likes_hidden: no_likes ? 'yes' : 'no',
        num_likes: num_likes,
        num_comments: num_comments,
        location_name: location.name,
        location_id: location.location_id,
        location_latlong: location.latlong,
        location_city: location.city,
        unix_timestamp: unix_at,
        missing_media: missing_media
    };
}

export function map_item(item) {
    // Detect ads and raise exception
    const link = py_get(item, 'link', '');
    if ((py_get(item, 'product_type', '') === 'ad') || (link && link.startsWith('https://www.facebook.com/ads/ig_redirect'))) {
        throw new MapItemException('appears to be Instagram ad, check raw data to confirm and ensure Zeeschuimer is up to date.');
    }

    const typename = py_get(item, '__typename', '');
    if (typename && typename.toLowerCase().includes('polaris')) {
        return new MappedItem(parse_polaris_item(item));
    } else if (typename && typename.startsWith('Graph')) {
        return new MappedItem(parse_graph_item(item));
    } else {
        return new MappedItem(parse_itemlist_item(item));
    }
}
// === end auto-generated ===
