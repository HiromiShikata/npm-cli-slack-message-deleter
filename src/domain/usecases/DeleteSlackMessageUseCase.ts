import type { SlackRepository } from './adapter-interfaces/SlackRepository';

export class DeleteOldMessagesUseCase {
  constructor(readonly slackRepository: SlackRepository) {}

  async execute(input: { channelId: string; minutesAgo: number }): Promise<{
    deletedCount: number;
    joinedChannel: boolean;
  }> {
    const { channelId, minutesAgo } = input;
    if (minutesAgo < 0 || !Number.isFinite(minutesAgo)) {
      throw new Error('InvalidMinutesAgo');
    }
    const thresholdTimestamp = new Date(Date.now() - minutesAgo * 60 * 1000);
    let cursor: string | undefined;
    let deletedCount = 0;

    let joinedChannel = false;
    try {
      await this.slackRepository.joinChannel(channelId);
      joinedChannel = true;
    } catch {
      console.error(
        `FailedToJoinChannel: ${channelId}. ProceedingWithoutJoining.`,
      );
    }

    while (true) {
      const { messages, nextCursor } = await this.slackRepository.getMessages(
        channelId,
        cursor,
      );

      for (const message of messages) {
        const messageTimestamp = new Date(parseInt(message.ts) * 1000);
        if (messageTimestamp < thresholdTimestamp) {
          await this.slackRepository.deleteMessage(
            channelId,
            message.ts,
            thresholdTimestamp,
          );
          deletedCount++;
        }
      }

      if (!nextCursor) {
        break;
      }
      if (nextCursor === cursor) {
        throw new Error('RepeatedHistoryCursor');
      }
      cursor = nextCursor;
    }

    return { deletedCount, joinedChannel };
  }
}
