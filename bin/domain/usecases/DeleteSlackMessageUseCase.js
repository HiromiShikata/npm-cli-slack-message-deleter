"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeleteOldMessagesUseCase = void 0;
class DeleteOldMessagesUseCase {
    constructor(slackRepository) {
        this.slackRepository = slackRepository;
    }
    async execute(input) {
        const { channelId, minutesAgo } = input;
        if (minutesAgo < 0 || !Number.isFinite(minutesAgo)) {
            throw new Error('InvalidMinutesAgo');
        }
        const thresholdTimestamp = new Date(Date.now() - minutesAgo * 60 * 1000);
        let cursor;
        let deletedCount = 0;
        let joinedChannel = false;
        try {
            await this.slackRepository.joinChannel(channelId);
            joinedChannel = true;
        }
        catch {
            console.error(`FailedToJoinChannel: ${channelId}. ProceedingWithoutJoining.`);
        }
        while (true) {
            const { messages, nextCursor } = await this.slackRepository.getMessages(channelId, cursor);
            for (const message of messages) {
                const messageTimestamp = new Date(parseInt(message.ts) * 1000);
                if (messageTimestamp < thresholdTimestamp) {
                    await this.slackRepository.deleteMessage(channelId, message.ts, thresholdTimestamp);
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
exports.DeleteOldMessagesUseCase = DeleteOldMessagesUseCase;
//# sourceMappingURL=DeleteSlackMessageUseCase.js.map