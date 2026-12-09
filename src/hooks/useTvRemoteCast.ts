import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { SUPABASE_TABLE, supabase } from '../lib/supabase';
import type { StorageMode } from '../types/stream';
import { buildInstantStreamTitle, isEphemeralSourceId } from '../utils/instantLinkHelpers';
import {
  getSourceVariantLabel,
  parseSourceUrlList,
  type PlayerModeOverride,
} from '../utils/streamHelpers';
import {
  detectDeviceDisplayName,
  getOrCreateDeviceId,
  loadTvReceiverPreference,
  saveTvReceiverPreference,
} from '../utils/tvEnvironment';

export type TvRemoteReceiverInfo = {
  deviceId: string;
  deviceName: string;
  isTvReceiver: true;
  activeSourceId: string;
  activeSourceName: string;
  activeVariantIndex: number;
  activeVariantCount: number;
  isEphemeralStream: boolean;
  isLiveStream: boolean;
  isBehindLive: boolean;
  autoCatchUpEnabled: boolean;
  isOledStageMode: boolean;
  updatedAt: number;
};

export type TvRemoteCommandType =
  | 'open_source'
  | 'open_instant_url'
  | 'exit_ephemeral'
  | 'seek_live'
  | 'toggle_auto_catchup'
  | 'reload'
  | 'cycle_variant'
  | 'prev_channel'
  | 'next_channel'
  | 'zap'
  | 'toggle_oled_stage'
  | 'toggle_mute'
  | 'toggle_left_panel';

type TvRemoteCommandPayload = {
  commandId: string;
  type: TvRemoteCommandType;
  targetDeviceId: string;
  senderDeviceId: string;
  senderName: string;
  sourceId?: string;
  sourceName?: string;
  variantIndex?: number;
  instantUrls?: string[];
  instantTitle?: string;
  instantPlayerMode?: PlayerModeOverride;
  ts: number;
};

type TvRemoteAckPayload = {
  toDeviceId: string;
  fromDeviceId: string;
  fromDeviceName: string;
  message: string;
  ts: number;
};

export type CastInstantUrlsParams = {
  urls: string[];
  title?: string;
  playerMode?: PlayerModeOverride;
  variantIndex?: number;
};

type UseTvRemoteCastParams = {
  storageMode: StorageMode;
  authUserEmail: string;
  canViewContent: boolean;
  activeSourceId: string;
  activeSourceName: string;
  activeVariantIndex: number;
  activeVariantCount: number;
  isLiveStream: boolean;
  isBehindLive: boolean;
  autoCatchUpEnabled: boolean;
  isOledStageMode: boolean;
  onRemoteOpenSource: (
    sourceId: string,
    variantIndex: number,
  ) => { ok: boolean; label: string };
  onRemoteOpenInstantUrl: (
    urls: string[],
    title: string,
    playerMode: PlayerModeOverride,
    variantIndex: number,
  ) => { ok: boolean; label: string };
  onRemoteExitEphemeral: () => string;
  onRemoteSeekLive: () => string;
  onRemoteToggleAutoCatchUp: () => string;
  onRemoteReload: () => string;
  onRemoteCycleVariant: () => string;
  onRemotePrevChannel: () => string;
  onRemoteNextChannel: () => string;
  onRemoteZap: () => string;
  onRemoteToggleOledStage: () => string;
  onRemoteToggleMute: () => string;
  onRemoteToggleLeftPanel: () => string;
};

type UseTvRemoteCastResult = {
  isTvReceiver: boolean;
  toggleTvReceiverMode: () => void;
  thisDeviceName: string;
  remoteReceivers: TvRemoteReceiverInfo[];
  selectedTargetId: string;
  setSelectedTargetId: (targetId: string) => void;
  activeTargetReceiver: TvRemoteReceiverInfo | null;
  castStatusNotice: string;
  remoteOsdMessage: string;
  castSourceToTv: (sourceId: string, sourceName: string, variantIndex?: number) => void;
  castInstantUrlsToTv: (params: CastInstantUrlsParams) => boolean;
  sendTvCommand: (
    type: Exclude<TvRemoteCommandType, 'open_source' | 'open_instant_url'>,
  ) => void;
};

const REMOTE_CMD_EVENT = 'tv_remote_cmd';
const REMOTE_ACK_EVENT = 'tv_remote_ack';

export function useTvRemoteCast({
  storageMode,
  authUserEmail,
  canViewContent,
  activeSourceId,
  activeSourceName,
  activeVariantIndex,
  activeVariantCount,
  isLiveStream,
  isBehindLive,
  autoCatchUpEnabled,
  isOledStageMode,
  onRemoteOpenSource,
  onRemoteOpenInstantUrl,
  onRemoteExitEphemeral,
  onRemoteSeekLive,
  onRemoteToggleAutoCatchUp,
  onRemoteReload,
  onRemoteCycleVariant,
  onRemotePrevChannel,
  onRemoteNextChannel,
  onRemoteZap,
  onRemoteToggleOledStage,
  onRemoteToggleMute,
  onRemoteToggleLeftPanel,
}: UseTvRemoteCastParams): UseTvRemoteCastResult {
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [thisDeviceName] = useState<string>(() => detectDeviceDisplayName());
  const [isTvReceiver, setIsTvReceiver] = useState<boolean>(() => loadTvReceiverPreference());
  const [remoteReceivers, setRemoteReceivers] = useState<TvRemoteReceiverInfo[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string>('all');
  const [castStatusNotice, setCastStatusNotice] = useState('');
  const [remoteOsdMessage, setRemoteOsdMessage] = useState('');
  const [isChannelReady, setIsChannelReady] = useState(false);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const isTvReceiverRef = useRef(isTvReceiver);
  isTvReceiverRef.current = isTvReceiver;

  const handlersRef = useRef({
    onRemoteOpenSource,
    onRemoteOpenInstantUrl,
    onRemoteExitEphemeral,
    onRemoteReload,
    onRemoteCycleVariant,
    onRemotePrevChannel,
    onRemoteNextChannel,
    onRemoteZap,
    onRemoteToggleOledStage,
    onRemoteToggleMute,
    onRemoteToggleLeftPanel,
  });
  handlersRef.current = {
    onRemoteOpenSource,
    onRemoteOpenInstantUrl,
    onRemoteExitEphemeral,
    onRemoteReload,
    onRemoteCycleVariant,
    onRemotePrevChannel,
    onRemoteNextChannel,
    onRemoteZap,
    onRemoteToggleOledStage,
    onRemoteToggleMute,
    onRemoteToggleLeftPanel,
  };

  const castNoticeTimerRef = useRef<number | null>(null);
  const remoteOsdTimerRef = useRef<number | null>(null);

  const showCastNotice = useCallback((text: string) => {
    if (castNoticeTimerRef.current !== null) {
      window.clearTimeout(castNoticeTimerRef.current);
    }
    setCastStatusNotice(text);
    castNoticeTimerRef.current = window.setTimeout(() => {
      setCastStatusNotice('');
      castNoticeTimerRef.current = null;
    }, 3800);
  }, []);

  const showRemoteOsd = useCallback((text: string) => {
    if (remoteOsdTimerRef.current !== null) {
      window.clearTimeout(remoteOsdTimerRef.current);
    }
    setRemoteOsdMessage(text);
    remoteOsdTimerRef.current = window.setTimeout(() => {
      setRemoteOsdMessage('');
      remoteOsdTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (castNoticeTimerRef.current !== null) {
        window.clearTimeout(castNoticeTimerRef.current);
      }
      if (remoteOsdTimerRef.current !== null) {
        window.clearTimeout(remoteOsdTimerRef.current);
      }
    };
  }, []);

  const toggleTvReceiverMode = useCallback(() => {
    setIsTvReceiver((prev) => {
      const next = !prev;
      saveTvReceiverPreference(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (
      selectedTargetId !== 'all' &&
      !remoteReceivers.some((item) => item.deviceId === selectedTargetId)
    ) {
      setSelectedTargetId('all');
    }
  }, [remoteReceivers, selectedTargetId]);

  useEffect(() => {
    const normalizedEmail = authUserEmail.trim().toLowerCase();
    if (!supabase || storageMode !== 'cloud' || !normalizedEmail || !canViewContent) {
      setRemoteReceivers([]);
      setIsChannelReady(false);
      channelRef.current = null;
      return;
    }

    let disposed = false;
    const channelTopic = `izle-tv-cast:${SUPABASE_TABLE}:${normalizedEmail}`;
    const channel = supabase.channel(channelTopic, {
      config: {
        presence: { key: deviceId },
        broadcast: { self: false },
      },
    });
    channelRef.current = channel;

    const syncPresenceList = () => {
      if (disposed) return;
      const state = channel.presenceState<Partial<TvRemoteReceiverInfo>>();
      const mapByDevice = new Map<string, TvRemoteReceiverInfo>();

      for (const entries of Object.values(state)) {
        for (const raw of entries) {
          if (!raw || raw.isTvReceiver !== true || !raw.deviceId || raw.deviceId === deviceId) {
            continue;
          }
          const rawActiveId = String(raw.activeSourceId || '');
          const info: TvRemoteReceiverInfo = {
            deviceId: String(raw.deviceId),
            deviceName: String(raw.deviceName || 'TV Ekran'),
            isTvReceiver: true,
            activeSourceId: rawActiveId,
            activeSourceName: String(raw.activeSourceName || ''),
            activeVariantIndex: Number(raw.activeVariantIndex ?? 0),
            activeVariantCount: Number(raw.activeVariantCount ?? 1),
            isEphemeralStream: Boolean(raw.isEphemeralStream ?? isEphemeralSourceId(rawActiveId)),
            isLiveStream: Boolean(raw.isLiveStream),
            isBehindLive: Boolean(raw.isBehindLive),
            autoCatchUpEnabled: raw.autoCatchUpEnabled !== false,
            isOledStageMode: Boolean(raw.isOledStageMode),
            updatedAt: Number(raw.updatedAt ?? 0),
          };
          const prev = mapByDevice.get(info.deviceId);
          if (!prev || info.updatedAt >= prev.updatedAt) {
            mapByDevice.set(info.deviceId, info);
          }
        }
      }

      const sorted = Array.from(mapByDevice.values()).sort((a, b) =>
        a.deviceName.localeCompare(b.deviceName, 'tr'),
      );
      setRemoteReceivers(sorted);
    };

    channel
      .on('presence', { event: 'sync' }, syncPresenceList)
      .on('presence', { event: 'join' }, syncPresenceList)
      .on('presence', { event: 'leave' }, syncPresenceList)
      .on('broadcast', { event: REMOTE_CMD_EVENT }, (envelope) => {
        if (disposed || !isTvReceiverRef.current) return;
        const payload = (envelope as { payload?: TvRemoteCommandPayload })?.payload;
        if (!payload || payload.senderDeviceId === deviceId) return;
        if (payload.targetDeviceId !== 'all' && payload.targetDeviceId !== deviceId) return;

        let ackText = '';

        if (payload.type === 'open_source' && payload.sourceId) {
          const vIdx = payload.variantIndex ?? 0;
          const res = handlersRef.current.onRemoteOpenSource(payload.sourceId, vIdx);
          if (res.ok) {
            const varSuffix = vIdx > 0 ? ` (${getSourceVariantLabel(vIdx)})` : '';
            ackText = `${res.label}${varSuffix} acildi`;
            showRemoteOsd(`📱 ${payload.senderName}: ${res.label}${varSuffix}`);
          } else {
            ackText = 'Kanal TV listesinde bulunamadi';
          }
        } else if (payload.type === 'open_instant_url' && Array.isArray(payload.instantUrls)) {
          const sanitizedUrls = parseSourceUrlList('', payload.instantUrls);
          const mode: PlayerModeOverride =
            payload.instantPlayerMode === 'video' || payload.instantPlayerMode === 'iframe'
              ? payload.instantPlayerMode
              : 'auto';
          const vIdx = payload.variantIndex ?? 0;
          const res = handlersRef.current.onRemoteOpenInstantUrl(
            sanitizedUrls,
            payload.instantTitle ?? '',
            mode,
            vIdx,
          );
          if (res.ok) {
            ackText = `⚡ ${res.label} oynatiliyor`;
            showRemoteOsd(`📱 ${payload.senderName}: ⚡ ${res.label}`);
          } else {
            ackText = 'Gonderilen anlik link gecersiz';
          }
        } else if (payload.type === 'exit_ephemeral') {
          ackText = handlersRef.current.onRemoteExitEphemeral();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'seek_live') {
          ackText = handlersRef.current.onRemoteSeekLive();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'toggle_auto_catchup') {
          ackText = handlersRef.current.onRemoteToggleAutoCatchUp();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'reload') {
          ackText = handlersRef.current.onRemoteReload();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'cycle_variant') {
          ackText = handlersRef.current.onRemoteCycleVariant();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'prev_channel') {
          ackText = handlersRef.current.onRemotePrevChannel();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'next_channel') {
          ackText = handlersRef.current.onRemoteNextChannel();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'zap') {
          ackText = handlersRef.current.onRemoteZap();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'toggle_oled_stage') {
          ackText = handlersRef.current.onRemoteToggleOledStage();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'toggle_mute') {
          ackText = handlersRef.current.onRemoteToggleMute();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        } else if (payload.type === 'toggle_left_panel') {
          ackText = handlersRef.current.onRemoteToggleLeftPanel();
          showRemoteOsd(`📱 ${payload.senderName}: ${ackText}`);
        }

        if (ackText) {
          const ack: TvRemoteAckPayload = {
            toDeviceId: payload.senderDeviceId,
            fromDeviceId: deviceId,
            fromDeviceName: thisDeviceName,
            message: ackText,
            ts: Date.now(),
          };
          void channel.send({
            type: 'broadcast',
            event: REMOTE_ACK_EVENT,
            payload: ack,
          });
        }
      })
      .on('broadcast', { event: REMOTE_ACK_EVENT }, (envelope) => {
        if (disposed) return;
        const ack = (envelope as { payload?: TvRemoteAckPayload })?.payload;
        if (!ack || ack.toDeviceId !== deviceId) return;
        showCastNotice(`✓ ${ack.fromDeviceName}: ${ack.message}`);
      })
      .subscribe((status) => {
        if (disposed) return;
        setIsChannelReady(status === 'SUBSCRIBED');
      });

    return () => {
      disposed = true;
      setIsChannelReady(false);
      setRemoteReceivers([]);
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [storageMode, authUserEmail, canViewContent, deviceId, thisDeviceName, showCastNotice, showRemoteOsd]);

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !isChannelReady) return;

    if (!isTvReceiver) {
      void channel.untrack();
      return;
    }

    const payload: TvRemoteReceiverInfo = {
      deviceId,
      deviceName: thisDeviceName,
      isTvReceiver: true,
      activeSourceId,
      activeSourceName,
      activeVariantIndex,
      activeVariantCount,
      isEphemeralStream: isEphemeralSourceId(activeSourceId),
      isLiveStream,
      isBehindLive,
      autoCatchUpEnabled,
      isOledStageMode,
      updatedAt: Date.now(),
    };

    void channel.track(payload);
  }, [
    isChannelReady,
    isTvReceiver,
    deviceId,
    thisDeviceName,
    activeSourceId,
    activeSourceName,
    activeVariantIndex,
    activeVariantCount,
    isLiveStream,
    isBehindLive,
    autoCatchUpEnabled,
    isOledStageMode,
  ]);

  const activeTargetReceiver = useMemo<TvRemoteReceiverInfo | null>(() => {
    if (remoteReceivers.length === 0) return null;
    if (selectedTargetId === 'all') return remoteReceivers[0];
    return (
      remoteReceivers.find((item) => item.deviceId === selectedTargetId) ?? remoteReceivers[0]
    );
  }, [remoteReceivers, selectedTargetId]);

  const castSourceToTv = useCallback(
    (sourceId: string, sourceName: string, variantIndex = 0) => {
      const channel = channelRef.current;
      if (!channel || !isChannelReady || remoteReceivers.length === 0) {
        showCastNotice('Acik bir TV ekrani bulunamadi. Once TV uzerinden paneli acin.');
        return;
      }

      const cmd: TvRemoteCommandPayload = {
        commandId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'open_source',
        targetDeviceId: selectedTargetId,
        senderDeviceId: deviceId,
        senderName: thisDeviceName,
        sourceId,
        sourceName,
        variantIndex,
        ts: Date.now(),
      };

      const varSuffix = variantIndex > 0 ? ` (${getSourceVariantLabel(variantIndex)})` : '';
      showCastNotice(`TV'ye gonderiliyor: ${sourceName}${varSuffix}...`);

      void channel.send({
        type: 'broadcast',
        event: REMOTE_CMD_EVENT,
        payload: cmd,
      });
    },
    [deviceId, isChannelReady, remoteReceivers.length, selectedTargetId, showCastNotice, thisDeviceName],
  );

  const castInstantUrlsToTv = useCallback(
    ({ urls, title = '', playerMode = 'auto', variantIndex = 0 }: CastInstantUrlsParams): boolean => {
      const validUrls = parseSourceUrlList('', urls);
      if (validUrls.length === 0) {
        showCastNotice('Gecerli bir yayin linki girin (http:// veya https://).');
        return false;
      }

      const channel = channelRef.current;
      if (!channel || !isChannelReady || remoteReceivers.length === 0) {
        showCastNotice('Acik bir TV ekrani bulunamadi. Once TV uzerinden paneli acin.');
        return false;
      }

      const resolvedTitle = buildInstantStreamTitle(title, validUrls[0]);
      const cmd: TvRemoteCommandPayload = {
        commandId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'open_instant_url',
        targetDeviceId: selectedTargetId,
        senderDeviceId: deviceId,
        senderName: thisDeviceName,
        instantUrls: validUrls,
        instantTitle: resolvedTitle,
        instantPlayerMode: playerMode,
        variantIndex,
        ts: Date.now(),
      };

      showCastNotice(`⚡ TV'ye anlik link gonderiliyor: ${resolvedTitle}...`);

      void channel.send({
        type: 'broadcast',
        event: REMOTE_CMD_EVENT,
        payload: cmd,
      });

      return true;
    },
    [deviceId, isChannelReady, remoteReceivers.length, selectedTargetId, showCastNotice, thisDeviceName],
  );

  const sendTvCommand = useCallback(
    (type: Exclude<TvRemoteCommandType, 'open_source' | 'open_instant_url'>) => {
      const channel = channelRef.current;
      if (!channel || !isChannelReady || remoteReceivers.length === 0) {
        showCastNotice('Acik bir TV ekrani bulunamadi.');
        return;
      }

      const cmd: TvRemoteCommandPayload = {
        commandId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        targetDeviceId: selectedTargetId,
        senderDeviceId: deviceId,
        senderName: thisDeviceName,
        ts: Date.now(),
      };

      void channel.send({
        type: 'broadcast',
        event: REMOTE_CMD_EVENT,
        payload: cmd,
      });
    },
    [deviceId, isChannelReady, remoteReceivers.length, selectedTargetId, showCastNotice, thisDeviceName],
  );

  return {
    isTvReceiver,
    toggleTvReceiverMode,
    thisDeviceName,
    remoteReceivers,
    selectedTargetId,
    setSelectedTargetId,
    activeTargetReceiver,
    castStatusNotice,
    remoteOsdMessage,
    castSourceToTv,
    castInstantUrlsToTv,
    sendTvCommand,
  };
}
