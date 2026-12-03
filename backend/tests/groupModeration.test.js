import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMENT_ONLY_PERMISSIONS,
  applyCommentOnlyGroupPermissions,
  handleGroupServiceMessage,
  handleUnauthorizedGroupMedia,
  isContentProtectionEnabled,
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

  it('enforces content protection and comment-only permissions while deleting member videos', async () => {
    assert.equal(isContentProtectionEnabled(), true);

    let appliedPerms = null;
    const permOk = await applyCommentOnlyGroupPermissions('-1005859426731', {
      setChatPermissions: async (_id, perms) => {
        appliedPerms = perms;
      },
    });
    assert.equal(permOk, true);
    assert.equal(appliedPerms.can_send_messages, true);
    assert.equal(appliedPerms.can_send_videos, false);
    assert.equal(COMMENT_ONLY_PERMISSIONS.can_send_documents, false);

    // Normal member tries to post a video -> deleted
    let memberDeleted = false;
    const removedMemberVideo = await handleUnauthorizedGroupMedia({
      chat: { id: -1005859426731, type: 'supergroup' },
      from: { id: 999 },
      message: { message_id: 71, video: { file_id: 'V1' } },
      telegram: { getChatMember: async () => ({ status: 'member' }) },
      deleteMessage: async () => {
        memberDeleted = true;
      },
    });
    assert.equal(removedMemberVideo, true);
    assert.equal(memberDeleted, true);

    // Normal member sends text comment -> allowed
    const allowedText = await handleUnauthorizedGroupMedia({
      chat: { id: -1005859426731, type: 'supergroup' },
      from: { id: 999 },
      message: { message_id: 72, text: 'សួស្ដី' },
    });
    assert.equal(allowedText, false);

    // Admin or Anonymous Admin (1087968824) uploads EP video -> allowed
    const allowedAnon = await handleUnauthorizedGroupMedia({
      chat: { id: -1005947069889, type: 'supergroup' },
      from: { id: 1087968824 },
      message: { message_id: 73, document: { file_id: 'EP1' } },
    });
    assert.equal(allowedAnon, false);
  });
});
