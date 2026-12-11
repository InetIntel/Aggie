// Converts a Downstream SocialMediaPost to an Aggie Report.

const { getSourceID, getChannel } = require('../sourceToChannel');
const { parseJunkipediaPostMetadata } = require('../utils/junkipediaUtils');
const SMTCTag = require('../../models/tag');

const OONI_TAG_NAME = 'connectivity test';

// Find-or-create so an unattended channel (OONI hourly, Atlas every 15 minutes) never
// needs a human to pre-create its tags in Settings first.
async function ensureTag(name, description) {
    const existing = await SMTCTag.findOne({ name });
    if (existing) return existing;
    try {
        // category is required by the tag schema
        return await SMTCTag.create({ name, description, category: 'measurement' });
    } catch (err) {
        // Another concurrent report creation won the race and created it first.
        return SMTCTag.findOne({ name });
    }
}

async function ensureOoniTag() {
    return ensureTag(OONI_TAG_NAME, 'OONI network connectivity measurement alerts');
}

const ATLAS_TAG_DESCRIPTIONS = {
    'Anchor': 'RIPE Atlas anchor round trip time and connectivity alerts',
    'Ping': 'RIPE Atlas ping measurement runs and alerts',
    'DNS': 'RIPE Atlas DNS measurement runs and alerts',
    'SSL': 'RIPE Atlas SSL certificate runs and alerts',
    'HTTP': 'RIPE Atlas HTTP runs and alerts',
    'NTP': 'RIPE Atlas NTP runs and alerts',
};

async function ensureAtlasTags(names) {
    const tags = [];
    for (const name of names || []) {
        if (!ATLAS_TAG_DESCRIPTIONS[name]) continue;
        const tag = await ensureTag(name, ATLAS_TAG_DESCRIPTIONS[name]);
        if (tag) tags.push(tag._id);
    }
    return tags;
}

module.exports = async function postToReport(post, next) {
    const {
        channel: channelID,
        platform,
        raw,
        isOutageEvent = false,
        isAsnScoped = false,
        asn  = null,
        outageStartedAt = null,
        outageEndedAt = null,
        isOutageOngoing = false,
        geoScope = null,
    } = post;

    const channel = getChannel(channelID);
    const sourceID = getSourceID(channelID);
    let isKeywordSearchTwitter = false;
    if (platform == 'twitter' && raw && raw.post) {
        isKeywordSearchTwitter = true;
    } 

    post._sources = [ sourceID ];
    if (platform === 'facebookdirect') {
        post._media = [ 'facebook' ];
    } else if (platform === 'instagramdirect') {
        post._media = [ 'instagram' ];
    } else if (platform === 'telegramBot') {
        post._media = [ 'telegram' ];
    } else {
        post._media = [ platform ];
    }
    post.tags = channel.tags;
    post.guid = post.guid || post.link || post.platformID || post.id || null;

    if (platform === 'ooni') {
        const ooniTag = await ensureOoniTag();
        if (ooniTag) post.smtcTags = [ooniTag._id];
    }

    if (platform === 'atlas') {
        const atlasTags = await ensureAtlasTags(raw && raw.tagNames);
        if (atlasTags.length) post.smtcTags = atlasTags;
    }

    post.isOutageEvent = isOutageEvent;
    post.isAsnScoped = isAsnScoped;
    if (asn !== null) {post.asn = asn};
    if (outageStartedAt !== null) {post.outageStartedAt = outageStartedAt};
    if (outageEndedAt !== null) {post.outageEndedAt = outageEndedAt};
    post.isOutageOngoing = isOutageOngoing;
    if (geoScope !== null) {post.geoScope = geoScope};


    let metadata;
    if (isKeywordSearchTwitter) {
        const { post, user } = raw;
                const {
                    id,
                    public_metrics: post_public_metrics,
                    referenced_tweets = [],
                } = post;
    
                const isRetweet = referenced_tweets.findIndex((t) => t.type === 'retweeted') !== -1;
                
                const {
                    retweet_count,
                    like_count,
                    reply_count,
                    impression_count
                } = post_public_metrics;
    
                const {
                    public_metrics: user_public_metrics
                } = user;
    
                const {
                    followers_count,
                    following_count,
                    verified,
                } = user_public_metrics;

                actualStatistics = {
                    view_count: impression_count ? impression_count : 0,
                    reply_count: reply_count ? reply_count : 0,
                    retweet_count: retweet_count ? retweet_count : 0,
                    like_count: like_count ? like_count : 0,
                }
    
                metadata = {
                    isKeywordSearchTwitter: true,
                    tweetID: id,
                    accountHandle: user.username,
                    accountUrl: user.url,
                    mediaUrl: null,
                    verified: verified ? verified : false,
                    actualStatistics:  actualStatistics,
                    followerCount: followers_count ? followers_count : 0,
                    followingCount: following_count ? following_count: 0,
                    retweetCount: retweet_count ? retweet_count : 0,
                    likeCount: like_count ? like_count : 0,
                    rawAPIResponse: raw,
                }
    } else if (
        platform === 'ioda' ||
        platform === 'cloudflare' ||
        platform === 'telegramBot' ||
        platform === 'ooni' ||
        platform === 'atlas'
    ) {
        metadata = {rawAPIResponse: raw} || null;
    } else if (platform === 'telegramUser') {
        metadata = {
            accountHandle: raw?.senderHandle || raw?.chatHandle || null,
            accountUrl: raw?.senderUrl || raw?.chatUrl || null,
            rawAPIResponse: raw,
        };
        if (Array.isArray(post.attachments) && post.attachments.length > 0) {
            metadata.attachments = post.attachments;
        }
    } else if (platform === 'mastodon') {
        metadata = {
            accountHandle: raw?.account?.acct ? `@${raw.account.acct}` : null,
            accountUrl: raw?.account?.url || null,
            rawAPIResponse: raw,
        };
        if (Array.isArray(post.attachments) && post.attachments.length > 0) {
            metadata.attachments = post.attachments;
        }
    } else {
        metadata = parseJunkipediaPostMetadata(raw);
    };

    post.metadata = metadata;

    await next();
}

// Used by scripts that save Atlas reports without going through the fetching pipeline.
module.exports.ensureAtlasTags = ensureAtlasTags;
