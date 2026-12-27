/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The door of a deck's room on Datalayer, as the decks of a space ask it:
 * where it is, who asks, what it answers, and what each refusal says.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeckDoorRefusal } from '../room';
import { DATALAYER_SOURCE, datalayerDeckRoomDoorUrl, datalayerDeckRooms, type DatalayerRoomsSession } from '../spaceRooms';

const ADA = { id: 'u-ada', name: 'Ada', color: '#8250df' };

const session = (over: Partial<DatalayerRoomsSession> = {}): DatalayerRoomsSession => ({
  spacerUrl: () => 'https://spacer.example/',
  token: () => 'iam-token',
  user: () => ADA,
  ...over,
});

const answered = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('the rooms of the decks of the Datalayer spaces', () => {
  it('names its source and who is signed in', () => {
    const rooms = datalayerDeckRooms(session());
    expect(rooms.source).toBe(DATALAYER_SOURCE);
    expect(rooms.user()).toEqual(ADA);
    expect(datalayerDeckRoomDoorUrl('https://spacer.example//', 'a/b')).toBe('https://spacer.example/api/spacer/v1/sync/deck/a%2Fb');
  });

  it('asks the door once, as the person signed in, and answers the room on the door\'s host', async () => {
    const fetchMock = vi.fn(async () =>
      answered(200, { endpoint: '/api/spacer/v1/sync/ws', kind: 'deck', token: 'room-token', access: 'update' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const door = await datalayerDeckRooms(session()).door('01JDECK');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [address, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(address).toBe('https://spacer.example/api/spacer/v1/sync/deck/01JDECK');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer iam-token' });
    expect(door).toEqual({ endpoint: 'wss://spacer.example/api/spacer/v1/sync/ws', kind: 'deck', token: 'room-token', access: 'update' });
  });

  it('answers view for a deck shared to view', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answered(200, { endpoint: '/api/spacer/v1/sync/ws', kind: 'deck', token: 't', access: 'view' })));
    expect((await datalayerDeckRooms(session()).door('01JDECK')).access).toBe('view');
  });

  it('says a deck is not shared when the door refuses (403)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answered(403, { success: false, message: 'Not authorized to access this item.' })));
    const refused = await datalayerDeckRooms(session()).door('01JDECK').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(DeckDoorRefusal);
    expect((refused as DeckDoorRefusal).status).toBe(403);
    expect((refused as DeckDoorRefusal).message).toMatch(/not shared with you/);
  });

  it('says the session has ended (401) and tells the host', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answered(401, { detail: 'Token expired' })));
    const signedOut = vi.fn();
    await expect(datalayerDeckRooms(session({ signedOut })).door('01JDECK')).rejects.toMatchObject({
      status: 401,
      message: expect.stringMatching(/session has ended/),
    });
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  it('says a deck is gone (404), and what any other refusal said', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answered(404, { detail: 'Not found' })));
    await expect(datalayerDeckRooms(session()).door('01JDECK')).rejects.toMatchObject({ status: 404, message: expect.stringMatching(/no longer in its space/) });
    vi.stubGlobal('fetch', vi.fn(async () => answered(503, { detail: 'Rooms are off' })));
    await expect(datalayerDeckRooms(session()).door('01JDECK')).rejects.toMatchObject({
      status: 503,
      message: 'The room of this deck was refused (503): Rooms are off',
    });
  });

  it('says a door that cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(datalayerDeckRooms(session()).door('01JDECK')).rejects.toThrow('The room of this deck cannot be reached: Failed to fetch');
  });

  it('refuses an answer that is not a deck room', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answered(200, { endpoint: '/api/spacer/v1/sync/ws', kind: 'document', token: 't', access: 'update' })));
    await expect(datalayerDeckRooms(session()).door('01JDECK')).rejects.toThrow(/not a deck/);
  });

  it('asks nothing when nobody is signed in, or no address was given', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(datalayerDeckRooms(session({ token: () => undefined })).door('01JDECK')).rejects.toMatchObject({
      status: 401,
      message: expect.stringMatching(/Sign in to Datalayer/),
    });
    await expect(datalayerDeckRooms(session({ spacerUrl: () => undefined })).door('01JDECK')).rejects.toThrow(/no address for the Datalayer spaces/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
