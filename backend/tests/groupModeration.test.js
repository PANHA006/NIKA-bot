import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleGroupServiceMessage,
  shouldDeleteServiceMessage,
} from '../src/utils/groupModeration.js';

describe('Group Moderation — Auto-delete Join/Leave service messages', () => {
  const originalFlag = process.env.AUTO_DELETE_SERVICE_MESSAGES;

  afterEach(() => {
    if (originalFlag === undefined) delete process.env.AUTO_DELETE_SERVICE_MESSAGES;
    else process.env.AUTO_DELETE_SERVICE_MESSAGES = originalFlag;
  });

  it('detects new_chat_members and left_chat_member in groups/supergroups only', () => {
    assert.equal(
      shouldDeleteServiceMessage(
        { new_chat_members: [{ id: 123, first_name: 'A' }] },
        { id: -1001, type: 'supergroup' }
      ),
      true
    );
    assert.equal(
      shouldDeleteServiceMessage(
        { left_chat_member: { id: 123, first_name: 'A' } },
        { id: -1001, type: 'group' }
      ),
      true
    );
    assert.equal(
      shouldDeleteServiceMessage(
        { new_chat_members: [{ id: 123 }] },
        { id: 123, type: 'private' }
      ),
      false
    );
    assert.equal(
      shouldDeleteServiceMessage({ text: 'hello' }, { id: -1001, type: 'supergroup' }),
      false
    );
  });

  it('respects AUTO_DELETE_SERVICE_MESSAGES=false', () => {
    process.env.AUTO_DELETE_SERVICE_MESSAGES = 'false';
    assert.equal(
      shouldDeleteServiceMessage(
        { new_chat_members: [{ id: 123 }] },
        { id: -1001, type: 'supergroup' }
      ),
      false
    );
  });

  it('deletes service message and handles delete errors gracefully', async () => {
    let deleted = false;
    const handled = await handleGroupServiceMessage({
      chat: { id: -1005859426731, type: 'supergroup' },
      message: { message_id: 55, new_chat_members: [{ id: 999 }] },
      deleteMessage: async () => {
        deleted = true;
      },
    });
    assert.equal(handled, true);
    assert.equal(deleted, true);

    const handledErr = await handleGroupServiceMessage({
      chat: { id: -1005859426731, type: 'supergroup' },
      message: { message_id: 56, left_chat_member: { id: 999 } },
      deleteMessage: async () => {
        throw new Error('not enough rights');
      },
    });
    assert.equal(handledErr, true);
  });
});
