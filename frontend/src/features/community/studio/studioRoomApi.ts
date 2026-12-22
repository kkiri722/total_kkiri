import { resolveApiUrl } from '../../release/api/client';
import { getFreshAccessToken } from '../../../shared/auth/supabaseClient';
import type { HubEconomyStatus } from '../../../shared/economy/HubEconomyContext';
import {
  createDefaultStudioRoom,
  type StudioLifetimeStats,
  type StudioRoomData,
} from './studioRoomCatalog';

const GUEST_STORAGE_KEY = 'kkiri_my_studio_guest_v1';

export interface StudioRoomStateResponse {
  room: StudioRoomData;
  owned_item_ids: string[];
  stats: StudioLifetimeStats;
  newly_unlocked_trophy_ids: string[];
  persisted_to: 'supabase' | 'sqlite';
  event_voucher_newly_granted?: boolean;
  economy?: HubEconomyStatus;
}

export interface StudioPurchaseResponse {
  item_id: string;
  already_owned: boolean;
  owned_item_ids: string[];
  economy: HubEconomyStatus;
}

export interface StudioBatchPurchaseResponse {
  purchased_item_ids: string[];
  shells_spent: number;
  owned_item_ids: string[];
  economy: HubEconomyStatus;
}

export function loadGuestStudioRoom(displayName?: string): StudioRoomData {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StudioRoomData;
      if (parsed && typeof parsed.room_theme === 'string') {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return createDefaultStudioRoom(displayName);
}

export function saveGuestStudioRoom(room: StudioRoomData): void {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(room));
  } catch {
    // ignore storage quota errors
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getFreshAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function fetchMyStudioRoom(): Promise<StudioRoomStateResponse> {
  const res = await fetch(resolveApiUrl('/api/hub/studio-room'), {
    method: 'GET',
    headers: await authHeaders(),
  });
  if (!res.ok) {
    throw new Error(`작업실을 불러오지 못했습니다. (${res.status})`);
  }
  return (await res.json()) as StudioRoomStateResponse;
}

export async function saveMyStudioRoom(room: StudioRoomData): Promise<StudioRoomStateResponse> {
  const res = await fetch(resolveApiUrl('/api/hub/studio-room'), {
    method: 'PUT',
    headers: await authHeaders(),
    body: JSON.stringify({
      room_name: room.room_name,
      room_theme: room.room_theme,
      lighting_mood: room.lighting_mood,
      kkiri_id: room.kkiri_id,
      kkiri_pos: room.kkiri_pos,
      placed_items: room.placed_items,
      wall_frames: room.wall_frames,
      sign_link: room.sign_link ?? null,
      is_public: room.is_public,
    }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.detail || `저장에 실패했습니다. (${res.status})`);
  }
  return (await res.json()) as StudioRoomStateResponse;
}

export async function purchaseStudioItem(itemId: string): Promise<StudioPurchaseResponse> {
  const res = await fetch(resolveApiUrl('/api/hub/studio-room/purchase'), {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ item_id: itemId }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.detail || `구매에 실패했습니다. (${res.status})`);
  }
  return data as StudioPurchaseResponse;
}

export async function purchaseStudioItemsBatch(
  itemIds: string[],
): Promise<StudioBatchPurchaseResponse> {
  const res = await fetch(resolveApiUrl('/api/hub/studio-room/purchase-batch'), {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ item_ids: itemIds }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.detail || `일괄 구매에 실패했습니다. (${res.status})`);
  }
  return data as StudioBatchPurchaseResponse;
}

export async function fetchPublicStudioRooms(limit = 12): Promise<StudioRoomData[]> {
  const token = await getFreshAccessToken().catch(() => null);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(resolveApiUrl(`/api/hub/studio-room/public?limit=${limit}`), {
    method: 'GET',
    headers,
  });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => null)) as { rooms?: StudioRoomData[] } | null;
  return Array.isArray(data?.rooms) ? data.rooms : [];
}

export async function toggleStudioRoomHeart(
  ownerId: string,
): Promise<{ owner_id: string; hearted: boolean; heart_count: number }> {
  const res = await fetch(resolveApiUrl(`/api/hub/studio-room/${encodeURIComponent(ownerId)}/heart`), {
    method: 'POST',
    headers: await authHeaders(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.detail || `하트 반영에 실패했습니다. (${res.status})`);
  }
  return data;
}
