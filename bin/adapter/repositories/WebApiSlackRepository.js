"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebApiSlackRepository = void 0;
const web_api_1 = require("@slack/web-api");
class WebApiSlackRepository {
    constructor(token) {
        this.client = new web_api_1.WebClient(token);
    }
    async getMessages(channelId, cursor) {
        const result = await this.client.conversations.history({
            channel: channelId,
            limit: 1000,
            cursor: cursor,
        });
        if (!('messages' in result) || !Array.isArray(result.messages)) {
            throw new Error('InvalidResponseFromSlackApi');
        }
        return {
            messages: result.messages.filter((message) => 'ts' in message && typeof message.ts === 'string'),
            nextCursor: result.response_metadata?.next_cursor,
        };
    }
    async deleteMessage(channelId, ts, repliesOlderThan) {
        try {
            await this.client.chat.delete({
                channel: channelId,
                ts: ts,
            });
        }
        catch (error) {
            if (error instanceof Error) {
                if (error.message.includes('message_not_found')) {
                    await this.deleteThreadReplies(channelId, ts, repliesOlderThan);
                    return;
                }
                throw new Error(`FailedToDeleteMessage: ${ts}. Error: ${error.message}`);
            }
            throw new Error(`FailedToDeleteMessage: ${ts}. UnknownError`);
        }
        await this.deleteThreadReplies(channelId, ts, repliesOlderThan);
    }
    async deleteThreadReplies(channelId, threadTs, repliesOlderThan) {
        try {
            const replies = [];
            let cursor;
            while (true) {
                const repliesResult = await this.client.conversations.replies({
                    channel: channelId,
                    ts: threadTs,
                    ...(cursor ? { cursor } : {}),
                });
                if ('messages' in repliesResult &&
                    Array.isArray(repliesResult.messages)) {
                    replies.push(...repliesResult.messages.filter((message) => 'ts' in message && typeof message.ts === 'string'));
                }
                const nextCursor = repliesResult.response_metadata?.next_cursor;
                if (!nextCursor) {
                    break;
                }
                if (nextCursor === cursor) {
                    throw new Error('RepeatedHistoryCursor');
                }
                cursor = nextCursor;
            }
            for (const reply of replies) {
                if (reply.ts !== threadTs &&
                    new Date(parseFloat(reply.ts) * 1000) < repliesOlderThan) {
                    await this.deleteReply(channelId, reply.ts);
                }
            }
        }
        catch (error) {
            if (error instanceof Error) {
                if (error.message.includes('thread_not_found')) {
                    return;
                }
            }
            throw error;
        }
    }
    async deleteReply(channelId, ts) {
        try {
            await this.client.chat.delete({ channel: channelId, ts });
        }
        catch (error) {
            if (error instanceof Error) {
                if (error.message.includes('message_not_found')) {
                    return;
                }
                throw new Error(`FailedToDeleteMessage: ${ts}. Error: ${error.message}`);
            }
            throw new Error(`FailedToDeleteMessage: ${ts}. UnknownError`);
        }
    }
    async joinChannel(channelId) {
        try {
            await this.client.conversations.join({ channel: channelId });
        }
        catch (error) {
            if (error instanceof Error) {
                if (error.message.includes('channel_not_found') ||
                    error.message.includes('is_private')) {
                    throw new Error(`CannotJoinChannel: ${channelId}. ChannelNotFoundOrPrivate`);
                }
                if (error.message.includes('already_in_channel')) {
                    return;
                }
                throw new Error(`FailedToJoinChannel: ${channelId}. Error: ${error.message}`);
            }
            throw new Error(`FailedToJoinChannel: ${channelId}. UnknownError`);
        }
    }
}
exports.WebApiSlackRepository = WebApiSlackRepository;
//# sourceMappingURL=WebApiSlackRepository.js.map