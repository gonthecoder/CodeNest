import assert from 'node:assert/strict';

export async function checkPhase5Lifecycle({
  api,
  app,
  models,
  request,
  chat,
  checked,
}) {
  assert.match(models.User.db.name, /^codenest_rag3_[a-f0-9]{16}$/);
  const { LearningAssistantStore } = api(
    './src/learning-roadmap/services/learning-assistant.store.ts',
  );
  const { RagProvider } = api('./src/learning-roadmap/providers/rag-provider.ts');
  const { getStorageToken, ThrottlerStorageService } = api('@nestjs/throttler');
  const store = app.get(LearningAssistantStore);
  const provider = app.get(RagProvider);
  assert.equal(
    provider.live,
    false,
    'Lifecycle checks must not invoke live Ollama',
  );
  const modelCallsBefore = provider.prompts.length;
  const [leaseOwner, throttledOwner] = await models.User.create([
    {
      displayName: 'Phase 5 expired lease fixture',
      email: 'phase5-lease@rag3.example.test',
      emailVerified: true,
      role: 'student',
    },
    {
      displayName: 'Phase 5 throttle fixture',
      email: 'phase5-throttle@rag3.example.test',
      emailVerified: true,
      role: 'student',
    },
  ]);

  const expired = await store.begin(
    String(leaseOwner._id),
    0,
    'Interrupted fixture request',
  );
  assert.equal((await chat(leaseOwner)).body.processing, true);
  const expiration = await models.LearningRoadmap.updateOne(
    {
      _id: expired.state._id,
      userId: leaseOwner._id,
      operationId: expired.turnId,
    },
    { $set: { operationExpiresAt: new Date(Date.now() - 1000) } },
  );
  assert.equal(expiration.matchedCount, 1);
  const beforeRecovery = (await chat(leaseOwner)).body;
  assert.equal(beforeRecovery.processing, false);
  const recovered = await request(
    '/me/learning-roadmap/proposals',
    leaseOwner,
    { expectedRevision: beforeRecovery.revision },
  );
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.revision, beforeRecovery.revision + 2);
  assert.equal(recovered.body.processing, false);
  assert.equal(
    recovered.body.assistantMessage.reply.fallbackReason,
    'GOAL_REQUIRED',
  );
  assert.equal(recovered.body.active, null);
  assert.equal(recovered.body.pending, null);

  const replacement = await store.begin(
    String(leaseOwner._id),
    recovered.body.revision,
    'New fixture request',
  );
  await store.release(expired);
  const held = await store.read(String(leaseOwner._id));
  assert.equal(held.revision, replacement.state.revision);
  assert.equal(String(held.operationId), String(replacement.turnId));
  const lateReply = {
    mode: 'SYSTEM',
    intent: 'ADVICE',
    content: 'EXPIRED_TURN_MUST_NOT_WRITE',
    sources: [],
    fallbackReason: null,
  };
  await assert.rejects(
    store.finish(expired, null, lateReply),
    (error) =>
      error.getStatus?.() === 409 &&
      error.getResponse?.().code === 'LEARNING_STATE_CONFLICT',
  );
  await store.finish(replacement, null, {
    ...lateReply,
    content: 'Replacement fixture request completed.',
  });
  assert.equal(
    await models.LearningMessage.countDocuments({
      userId: leaseOwner._id,
      content: lateReply.content,
    }),
    0,
  );
  assert.equal((await chat(leaseOwner)).body.processing, false);
  checked(
    'Phase 5: an expired operation lease recovers without waiting; stale finish/release cannot overwrite its replacement',
  );

  // Keep real counters last: earlier lifecycle requests deliberately bypass the shared IP allowance.
  const storage = app.get(getStorageToken());
  const originalIncrement = storage.increment;
  const realStorage = new ThrottlerStorageService();
  storage.increment = realStorage.increment.bind(realStorage);
  try {
    let revision = (await chat(throttledOwner)).body.revision;
    for (let index = 0; index < 5; index++) {
      const accepted = await request(
        '/me/learning-roadmap/proposals',
        throttledOwner,
        { expectedRevision: revision },
      );
      assert.equal(
        accepted.status,
        200,
        `Proposal request ${index + 1} should be allowed`,
      );
      assert.equal(
        accepted.body.assistantMessage.reply.fallbackReason,
        'GOAL_REQUIRED',
      );
      revision = accepted.body.revision;
    }
    const messagesBeforeBlock = await models.LearningMessage.countDocuments({
      userId: throttledOwner._id,
    });
    const blocked = await request(
      '/me/learning-roadmap/proposals',
      throttledOwner,
      { expectedRevision: revision },
    );
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'TOO_MANY_REQUESTS');
    assert.equal((await chat(throttledOwner)).body.revision, revision);
    assert.equal(
      await models.LearningMessage.countDocuments({
        userId: throttledOwner._id,
      }),
      messagesBeforeBlock,
    );
    assert.equal(provider.prompts.length, modelCallsBefore);
    checked(
      'Phase 5: real HTTP throttling allows five proposals then returns 429 without writing a message or calling AI',
    );
  } finally {
    storage.increment = originalIncrement;
    realStorage.onApplicationShutdown();
  }
  return {
    expiredLeaseRecovery: 'PASS',
    staleTurnBlocked: 'PASS',
    realHttpRateLimit: 'PASS',
    allowedProposalsPerMinute: 5,
    blockedRequestNumber: 6,
    modelCalls: provider.prompts.length - modelCallsBefore,
  };
}
