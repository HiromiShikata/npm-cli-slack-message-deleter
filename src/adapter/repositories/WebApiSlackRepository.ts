import { WebClient } from '@slack/web-api';
import type { SlackRepository } from '../../domain/usecases/adapter-interfaces/SlackRepository';
import type { SlackMessage } from '../../domain/entities/SlackMessage';

export class WebApiSlackRepository implements SlackRepository {
  private client: WebClient;

  constructor(token: string) {
    this.client = new WebClient(token);
  }

  async getMessages(
    channelId: string,
    cursor?: string,
  ): Promise<{ messages: SlackMessage[]; nextCursor?: string }> {
    const result = await this.client.conversations.history({
      channel: channelId,
      limit: 1000,
      cursor: cursor,
    });

    if (!('messages' in result) || !Array.isArray(result.messages)) {
      throw new Error('InvalidResponseFromSlackApi');
    }

    return {
      messages: result.messages.filter(
        (message): message is SlackMessage =>
          'ts' in message && typeof message.ts === 'string',
      ),
      nextCursor: result.response_metadata?.next_cursor,
    };
  }

  async deleteMessage(
    channelId: string,
    ts: string,
    repliesOlderThan: Date = new Date(Number.MAX_SAFE_INTEGER),
  ): Promise<void> {
    try {
      await this.client.chat.delete({
        channel: channelId,
        ts: ts,
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes('message_not_found')) {
          await this.deleteThreadReplies(channelId, ts, repliesOlderThan);
          return;
        }
        throw new Error(
          `FailedToDeleteMessage: ${ts}. Error: ${error.message}`,
        );
      }
      throw new Error(`FailedToDeleteMessage: ${ts}. UnknownError`);
    }

    await this.deleteThreadReplies(channelId, ts, repliesOlderThan);
  }

  private async deleteThreadReplies(
    channelId: string,
    threadTs: string,
    repliesOlderThan: Date,
  ): Promise<void> {
    try {
      const replies: SlackMessage[] = [];
      let cursor: string | undefined;
      while (true) {
        const repliesResult = await this.client.conversations.replies({
          channel: channelId,
          ts: threadTs,
          ...(cursor ? { cursor } : {}),
        });

        if (
          'messages' in repliesResult &&
          Array.isArray(repliesResult.messages)
        ) {
          replies.push(
            ...repliesResult.messages.filter(
              (message): message is SlackMessage =>
                'ts' in message && typeof message.ts === 'string',
            ),
          );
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
        if (
          reply.ts !== threadTs &&
          (new Date(parseFloat(reply.ts) * 1000) < repliesOlderThan ||
            (repliesOlderThan < new Date(parseFloat(threadTs) * 1000) &&
              new Date(parseFloat(reply.ts) * 1000) <
                new Date(parseFloat(threadTs) * 1000)))
        ) {
          await this.deleteReply(channelId, reply.ts);
        }
      }
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes('thread_not_found')) {
          return;
        }
      }
      throw error;
    }
  }

  private async deleteReply(channelId: string, ts: string): Promise<void> {
    try {
      await this.client.chat.delete({ channel: channelId, ts });
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(
          `FailedToDeleteMessage: ${ts}. Error: ${error.message}`,
        );
      }
      throw new Error(`FailedToDeleteMessage: ${ts}. UnknownError`);
    }
  }

  async joinChannel(channelId: string): Promise<void> {
    try {
      await this.client.conversations.join({ channel: channelId });
    } catch (error) {
      if (error instanceof Error) {
        if (
          error.message.includes('channel_not_found') ||
          error.message.includes('is_private')
        ) {
          throw new Error(
            `CannotJoinChannel: ${channelId}. ChannelNotFoundOrPrivate`,
          );
        }
        if (error.message.includes('already_in_channel')) {
          return;
        }
        throw new Error(
          `FailedToJoinChannel: ${channelId}. Error: ${error.message}`,
        );
      }
      throw new Error(`FailedToJoinChannel: ${channelId}. UnknownError`);
    }
  }
}
