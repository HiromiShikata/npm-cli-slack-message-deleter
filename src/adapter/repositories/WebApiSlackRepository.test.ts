import { WebClient } from '@slack/web-api';
import { WebApiSlackRepository } from './WebApiSlackRepository';

const mockChatDelete = jest.fn();
const mockConversationsHistory = jest.fn();
const mockConversationsJoin = jest.fn();
const mockConversationsReplies = jest.fn();

jest.mock('@slack/web-api', () => ({
  WebClient: jest.fn().mockImplementation(() => ({
    chat: { delete: mockChatDelete },
    conversations: {
      history: mockConversationsHistory,
      join: mockConversationsJoin,
      replies: mockConversationsReplies,
    },
  })),
}));

describe('WebApiSlackRepository', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChatDelete.mockResolvedValue({ ok: true });
    mockConversationsHistory.mockResolvedValue({ messages: [] });
    mockConversationsJoin.mockResolvedValue({ ok: true });
    mockConversationsReplies.mockResolvedValue({ messages: [] });
  });

  describe('getMessages', () => {
    test('ReturnsMessagesAndNextCursor', async () => {
      mockConversationsHistory.mockResolvedValue({
        messages: [{ ts: '1600000000.000000' }, { text: 'ignored' }],
        response_metadata: { next_cursor: 'next-cursor' },
      });
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.getMessages('channel', 'current-cursor'),
      ).resolves.toEqual({
        messages: [{ ts: '1600000000.000000' }],
        nextCursor: 'next-cursor',
      });
      expect(mockConversationsHistory).toHaveBeenCalledWith({
        channel: 'channel',
        limit: 1000,
        cursor: 'current-cursor',
      });
    });

    test('RejectsInvalidHistoryResponse', async () => {
      mockConversationsHistory.mockResolvedValue({ messages: 'invalid' });
      const repository = new WebApiSlackRepository('token');

      await expect(repository.getMessages('channel')).rejects.toThrow(
        'InvalidResponseFromSlackApi',
      );
    });
  });

  describe('deleteMessage', () => {
    test('DeletesParentMessage', async () => {
      const repository = new WebApiSlackRepository('token');

      await repository.deleteMessage(
        'channel',
        '1600000000.000000',
        new Date('2020-09-13T12:00:01.000Z'),
      );

      expect(mockChatDelete).toHaveBeenCalledWith({
        channel: 'channel',
        ts: '1600000000.000000',
      });
    });

    test('DeletesOldRepliesAcrossPagesAndKeepsNewReplies', async () => {
      mockConversationsReplies
        .mockResolvedValueOnce({
          messages: [
            { ts: '1600000000.000000' },
            { ts: '1599999999.000000' },
            { ts: '1600000001.000000' },
          ],
          response_metadata: { next_cursor: 'reply-cursor' },
        })
        .mockResolvedValueOnce({
          messages: [{ ts: '1600000000.000000' }, { ts: '1599999998.000000' }],
          response_metadata: { next_cursor: '' },
        });
      const repository = new WebApiSlackRepository('token');

      await repository.deleteMessage(
        'channel',
        '1600000000.000000',
        new Date('2020-09-13T12:26:40.500Z'),
      );

      expect(mockConversationsReplies).toHaveBeenNthCalledWith(1, {
        channel: 'channel',
        ts: '1600000000.000000',
      });
      expect(mockConversationsReplies).toHaveBeenNthCalledWith(2, {
        channel: 'channel',
        ts: '1600000000.000000',
        cursor: 'reply-cursor',
      });
      expect(mockChatDelete).toHaveBeenCalledTimes(3);
      expect(mockChatDelete).toHaveBeenCalledWith({
        channel: 'channel',
        ts: '1599999999.000000',
      });
      expect(mockChatDelete).toHaveBeenCalledWith({
        channel: 'channel',
        ts: '1599999998.000000',
      });
      expect(mockChatDelete).not.toHaveBeenCalledWith({
        channel: 'channel',
        ts: '1600000001.000000',
      });
    });

    test('RejectsRepeatedReplyCursor', async () => {
      mockConversationsReplies.mockResolvedValue({
        messages: [],
        response_metadata: { next_cursor: 'repeated-cursor' },
      });
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.deleteMessage(
          'channel',
          '1600000000.000000',
          new Date('2020-09-13T12:26:40.500Z'),
        ),
      ).rejects.toThrow('RepeatedHistoryCursor');
    });

    test('ContinuesDeletingRepliesWhenReplyIsNotFound', async () => {
      mockConversationsReplies.mockResolvedValue({
        messages: [{ ts: '1599999999.000000' }, { ts: '1599999998.000000' }],
      });
      mockChatDelete.mockImplementation(({ ts }: { ts: string }) =>
        ts === '1599999999.000000'
          ? Promise.reject(new Error('message_not_found'))
          : Promise.resolve({ ok: true }),
      );
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.deleteMessage(
          'channel',
          '1600000000.000000',
          new Date('2020-09-13T12:26:40.500Z'),
        ),
      ).resolves.toBeUndefined();
      expect(mockChatDelete).toHaveBeenCalledWith({
        channel: 'channel',
        ts: '1599999998.000000',
      });
    });

    test('RejectsReplyDeleteErrors', async () => {
      mockConversationsReplies.mockResolvedValue({
        messages: [{ ts: '1599999999.000000' }],
      });
      mockChatDelete.mockImplementation(({ ts }: { ts: string }) =>
        ts === '1599999999.000000'
          ? Promise.reject(new Error('ratelimited'))
          : Promise.resolve({ ok: true }),
      );
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.deleteMessage(
          'channel',
          '1600000000.000000',
          new Date('2020-09-13T12:26:40.500Z'),
        ),
      ).rejects.toThrow(
        'FailedToDeleteMessage: 1599999999.000000. Error: ratelimited',
      );
    });

    test('IgnoresMessageNotFound', async () => {
      mockChatDelete.mockRejectedValue(new Error('message_not_found'));
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.deleteMessage(
          'channel',
          '1600000000.000000',
          new Date('2020-09-13T12:00:00.000Z'),
        ),
      ).resolves.toBeUndefined();
    });

    test('IgnoresThreadNotFound', async () => {
      mockConversationsReplies.mockRejectedValue(new Error('thread_not_found'));
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.deleteMessage(
          'channel',
          '1600000000.000000',
          new Date('2020-09-13T12:00:00.000Z'),
        ),
      ).resolves.toBeUndefined();
    });

    test('FormatsDeleteErrors', async () => {
      mockChatDelete.mockRejectedValue(new Error('permission_denied'));
      const repository = new WebApiSlackRepository('token');

      await expect(
        repository.deleteMessage(
          'channel',
          '1600000000.000000',
          new Date('2020-09-13T12:00:00.000Z'),
        ),
      ).rejects.toThrow(
        'FailedToDeleteMessage: 1600000000.000000. Error: permission_denied',
      );
    });
  });

  describe('joinChannel', () => {
    test.each([
      ['already_in_channel', undefined],
      [
        'channel_not_found',
        'CannotJoinChannel: channel. ChannelNotFoundOrPrivate',
      ],
      ['is_private', 'CannotJoinChannel: channel. ChannelNotFoundOrPrivate'],
      [
        'permission_denied',
        'FailedToJoinChannel: channel. Error: permission_denied',
      ],
    ])('HandlesJoinErrors', async (errorMessage, expectedError) => {
      mockConversationsJoin.mockRejectedValue(new Error(errorMessage));
      const repository = new WebApiSlackRepository('token');

      const result = repository.joinChannel('channel');
      if (expectedError) {
        await expect(result).rejects.toThrow(expectedError);
      } else {
        await expect(result).resolves.toBeUndefined();
      }
    });
  });

  test('CreatesWebClientWithToken', () => {
    new WebApiSlackRepository('token');

    expect(WebClient).toHaveBeenCalledWith('token');
  });
});
