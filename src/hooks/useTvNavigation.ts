import { Dispatch, RefObject, SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import type {
  CategoryFilter,
  StreamSource,
  TvFocusArea,
  TvPlayerControl,
} from '../types/stream';
import {
  getRemoteColorAction,
  isRemoteBackKey,
  isSmartTvBrowser,
} from '../utils/tvEnvironment';

type UseTvNavigationParams = {
  canViewContent: boolean;
  isLeftPanelOpen: boolean;
  openLeftPanel: () => void;
  toggleLeftPanel: () => void;
  closeLeftPanel: () => void;
  isOledStageMode: boolean;
  toggleOledStageMode: () => void;
  exitOledStageMode: () => void;
  showSourceList: boolean;
  setShowSourceList: Dispatch<SetStateAction<boolean>>;
  activeSourceId: string;
  tvNavigableSources: StreamSource[];
  tvCategoryOptions: ReadonlyArray<{ value: CategoryFilter; label: string }>;
  selectedCategoryFilter: CategoryFilter;
  onSelectCategoryFilter: (filter: CategoryFilter) => void;
  tvPlayerControls: ReadonlyArray<{ key: TvPlayerControl; label: string }>;
  playbackMode: 'iframe' | 'video';
  videoRef: RefObject<HTMLVideoElement | null>;
  onSelectSource: (id: string) => void;
  onZapPreviousChannel: () => void;
  onToggleAutoSwitch: () => void;
  onCycleVariant: () => void;
  onSeekToLive: () => void;
  onReloadSource: () => void;
  onPreviousSource: () => void;
  onNextSource: () => void;
  onToggleFullscreen: () => void;
};

type UseTvNavigationResult = {
  isTvMode: boolean;
  toggleTvMode: () => void;
  focusedSourceId: string;
  setFocusedSourceId: Dispatch<SetStateAction<string>>;
  tvFocusArea: TvFocusArea;
  setTvFocusArea: Dispatch<SetStateAction<TvFocusArea>>;
  tvCategoryIndex: number;
  setTvCategoryIndex: Dispatch<SetStateAction<number>>;
  tvPlayerControlIndex: number;
  setTvPlayerControlIndex: Dispatch<SetStateAction<number>>;
  channelNumberOsd: string;
};

const DIGIT_BUFFER_COMMIT_MS = 1150;

export function useTvNavigation({
  canViewContent,
  isLeftPanelOpen,
  openLeftPanel,
  toggleLeftPanel,
  closeLeftPanel,
  isOledStageMode,
  toggleOledStageMode,
  exitOledStageMode,
  showSourceList,
  setShowSourceList,
  activeSourceId,
  tvNavigableSources,
  tvCategoryOptions,
  selectedCategoryFilter,
  onSelectCategoryFilter,
  tvPlayerControls,
  playbackMode,
  videoRef,
  onSelectSource,
  onZapPreviousChannel,
  onToggleAutoSwitch,
  onCycleVariant,
  onSeekToLive,
  onReloadSource,
  onPreviousSource,
  onNextSource,
  onToggleFullscreen,
}: UseTvNavigationParams): UseTvNavigationResult {
  const [isTvMode, setIsTvMode] = useState<boolean>(() => isSmartTvBrowser());
  const [focusedSourceId, setFocusedSourceId] = useState('');
  const [tvFocusArea, setTvFocusArea] = useState<TvFocusArea>('sources');
  const [tvCategoryIndex, setTvCategoryIndex] = useState(0);
  const [tvPlayerControlIndex, setTvPlayerControlIndex] = useState(0);
  const [channelNumberOsd, setChannelNumberOsd] = useState('');

  const digitBufferRef = useRef('');
  const digitCommitTimerRef = useRef<number | null>(null);
  const osdHideTimerRef = useRef<number | null>(null);

  const clearDigitTimers = useCallback(() => {
    if (digitCommitTimerRef.current !== null) {
      window.clearTimeout(digitCommitTimerRef.current);
      digitCommitTimerRef.current = null;
    }
    if (osdHideTimerRef.current !== null) {
      window.clearTimeout(osdHideTimerRef.current);
      osdHideTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearDigitTimers, [clearDigitTimers]);

  const showTemporaryOsd = useCallback((label: string, durationMs = 2200) => {
    if (osdHideTimerRef.current !== null) {
      window.clearTimeout(osdHideTimerRef.current);
    }
    setChannelNumberOsd(label);
    osdHideTimerRef.current = window.setTimeout(() => {
      setChannelNumberOsd('');
      osdHideTimerRef.current = null;
    }, durationMs);
  }, []);

  const commitDigitChannelJump = useCallback(
    (rawDigits: string) => {
      digitBufferRef.current = '';
      if (digitCommitTimerRef.current !== null) {
        window.clearTimeout(digitCommitTimerRef.current);
        digitCommitTimerRef.current = null;
      }

      const channelNumber = Number.parseInt(rawDigits, 10);
      if (!Number.isFinite(channelNumber) || channelNumber <= 0) {
        setChannelNumberOsd('');
        return;
      }

      if (channelNumber > tvNavigableSources.length) {
        showTemporaryOsd(`Kanal ${channelNumber} bulunamadi (1-${tvNavigableSources.length})`, 2000);
        return;
      }

      const target = tvNavigableSources[channelNumber - 1];
      if (!target) return;

      onSelectSource(target.id);
      setFocusedSourceId(target.id);
      showTemporaryOsd(`${channelNumber}. ${target.name}`, 2200);
    },
    [onSelectSource, showTemporaryOsd, tvNavigableSources],
  );

  const toggleTvMode = useCallback(() => {
    setIsTvMode((prev) => {
      const next = !prev;
      if (next) {
        setShowSourceList(true);
        setTvFocusArea('categories');
      }
      return next;
    });
  }, [setShowSourceList]);

  useEffect(() => {
    if (tvPlayerControls.length > 0 && tvPlayerControlIndex >= tvPlayerControls.length) {
      setTvPlayerControlIndex(0);
    }
  }, [tvPlayerControlIndex, tvPlayerControls.length]);

  useEffect(() => {
    if ((!isLeftPanelOpen || isOledStageMode) && tvFocusArea !== 'playerControls') {
      setTvFocusArea('playerControls');
    }
  }, [isLeftPanelOpen, isOledStageMode, tvFocusArea]);

  useEffect(() => {
    if (!isTvMode) {
      setFocusedSourceId('');
      setTvFocusArea('sources');
      return;
    }

    if (!showSourceList) {
      setShowSourceList(true);
    }

    const activeInList = tvNavigableSources.some((source) => source.id === activeSourceId);
    const firstId = tvNavigableSources[0]?.id ?? '';

    setFocusedSourceId((prev) => {
      if (prev && tvNavigableSources.some((source) => source.id === prev)) return prev;
      if (activeInList) return activeSourceId;
      return firstId;
    });
  }, [isTvMode, tvNavigableSources, activeSourceId, showSourceList, setShowSourceList]);

  useEffect(() => {
    const selectedIndex = tvCategoryOptions.findIndex(
      (option) => option.value === selectedCategoryFilter,
    );
    if (selectedIndex >= 0) {
      setTvCategoryIndex(selectedIndex);
    }
  }, [selectedCategoryFilter, tvCategoryOptions]);

  useEffect(() => {
    if (!isTvMode) return;
    if (tvFocusArea === 'sources' && tvNavigableSources.length === 0) {
      setTvFocusArea('categories');
    }
  }, [isTvMode, tvFocusArea, tvNavigableSources.length]);

  useEffect(() => {
    if (!canViewContent) return;

    function handleGlobalRemoteAndNumericKeys(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      const colorAction = getRemoteColorAction(event);
      if (colorAction === 'red') {
        event.preventDefault();
        onReloadSource();
        showTemporaryOsd('↻ Yayin yenileniyor...', 1800);
        return;
      }
      if (colorAction === 'green') {
        event.preventDefault();
        onCycleVariant();
        return;
      }
      if (colorAction === 'yellow') {
        event.preventDefault();
        if (isOledStageMode) {
          exitOledStageMode();
          openLeftPanel();
        } else {
          toggleLeftPanel();
        }
        return;
      }
      if (colorAction === 'blue') {
        event.preventDefault();
        toggleOledStageMode();
        return;
      }

      if (isRemoteBackKey(event)) {
        if (digitBufferRef.current) {
          event.preventDefault();
          digitBufferRef.current = '';
          setChannelNumberOsd('');
          return;
        }
        if (isOledStageMode) {
          event.preventDefault();
          exitOledStageMode();
          return;
        }
        if (isTvMode && isLeftPanelOpen) {
          event.preventDefault();
          closeLeftPanel();
          return;
        }
      }

      if (
        event.key === 'ChannelUp' ||
        event.key === 'MediaTrackNext' ||
        event.key === 'ChannelDown' ||
        event.key === 'MediaTrackPrevious'
      ) {
        event.preventDefault();
        if (tvNavigableSources.length > 0) {
          if (event.key === 'ChannelUp' || event.key === 'MediaTrackNext') {
            onNextSource();
          } else {
            onPreviousSource();
          }
        }
        return;
      }

      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();

        if (event.key === '0' && digitBufferRef.current === '') {
          onZapPreviousChannel();
          showTemporaryOsd('↩ Onceki Kanal (Zap)', 1600);
          return;
        }

        const nextDigits = `${digitBufferRef.current}${event.key}`.slice(0, 3);
        digitBufferRef.current = nextDigits;

        const previewNum = Number.parseInt(nextDigits, 10);
        const previewSource =
          previewNum >= 1 && previewNum <= tvNavigableSources.length
            ? tvNavigableSources[previewNum - 1]
            : null;

        setChannelNumberOsd(
          previewSource ? `Kanal ${nextDigits} • ${previewSource.name}` : `Kanal ${nextDigits}_`,
        );

        if (digitCommitTimerRef.current !== null) {
          window.clearTimeout(digitCommitTimerRef.current);
        }
        digitCommitTimerRef.current = window.setTimeout(() => {
          commitDigitChannelJump(nextDigits);
        }, DIGIT_BUFFER_COMMIT_MS);
        return;
      }

      if (event.key === 'Enter' && digitBufferRef.current !== '') {
        event.preventDefault();
        commitDigitChannelJump(digitBufferRef.current);
      }
    }

    window.addEventListener('keydown', handleGlobalRemoteAndNumericKeys);
    return () => window.removeEventListener('keydown', handleGlobalRemoteAndNumericKeys);
  }, [
    canViewContent,
    closeLeftPanel,
    commitDigitChannelJump,
    exitOledStageMode,
    isLeftPanelOpen,
    isOledStageMode,
    isTvMode,
    onCycleVariant,
    onNextSource,
    onPreviousSource,
    onReloadSource,
    onZapPreviousChannel,
    openLeftPanel,
    showTemporaryOsd,
    toggleLeftPanel,
    toggleOledStageMode,
    tvNavigableSources,
  ]);

  useEffect(() => {
    if (!isTvMode || !canViewContent) return;

    function focusLeftPanel() {
      if (isOledStageMode) {
        exitOledStageMode();
      }
      openLeftPanel();
      if (tvNavigableSources.length > 0) {
        setTvFocusArea('sources');
      } else {
        setTvFocusArea('categories');
      }
    }

    function focusRightPanel() {
      setTvFocusArea('playerControls');
    }

    function moveArea(direction: 1 | -1) {
      const areas: TvFocusArea[] = ['categories', 'sources', 'playerControls'];
      const activeAreas = areas.filter((area) =>
        area !== 'sources' ? true : tvNavigableSources.length > 0,
      );
      const currentIndex = Math.max(activeAreas.indexOf(tvFocusArea), 0);
      const nextIndex = (currentIndex + direction + activeAreas.length) % activeAreas.length;
      setTvFocusArea(activeAreas[nextIndex]);
    }

    function activateTvControl(control: TvPlayerControl) {
      if (control === 'toggleAutoSwitch') {
        onToggleAutoSwitch();
      }
      if (control === 'cycleVariant') {
        onCycleVariant();
      }
      if (control === 'seekToLive') {
        onSeekToLive();
      }
      if (control === 'reloadSource') {
        onReloadSource();
      }
      if (control === 'previousSource') {
        onPreviousSource();
      }
      if (control === 'nextSource') {
        onNextSource();
      }
      if (control === 'toggleOledStage') {
        toggleOledStageMode();
      }
      if (control === 'toggleFullscreen') {
        onToggleFullscreen();
      }
    }

    function seekVideoBy(seconds: number) {
      const video = videoRef.current;
      if (!video || playbackMode !== 'video') return false;

      const target = Math.max(0, video.currentTime + seconds);
      try {
        if (Number.isFinite(video.duration) && video.duration > 0 && video.duration < 86400 * 3) {
          video.currentTime = Math.min(target, video.duration);
        } else if (video.buffered && video.buffered.length > 0) {
          const maxEdge = Math.max(0, video.buffered.end(video.buffered.length - 1) - 1.0);
          video.currentTime = seconds > 0 ? Math.min(target, maxEdge) : target;
        } else {
          video.currentTime = target;
        }
        return true;
      } catch {
        return false;
      }
    }

    function handleTvKeyNavigation(event: KeyboardEvent) {
      if (event.defaultPrevented) return;

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      const isNextChannelKey = event.key === 'PageUp';
      const isPreviousChannelKey = event.key === 'PageDown';
      const isSeekForwardKey = event.key === 'MediaFastForward';
      const isSeekBackwardKey = event.key === 'MediaRewind';

      if (isNextChannelKey || isPreviousChannelKey) {
        event.preventDefault();
        if (tvNavigableSources.length > 0) {
          if (isNextChannelKey) {
            onNextSource();
          } else {
            onPreviousSource();
          }
          if (!isOledStageMode) {
            setTvFocusArea('sources');
          }
        }
        return;
      }

      if (isSeekForwardKey || isSeekBackwardKey) {
        event.preventDefault();
        seekVideoBy(isSeekForwardKey ? 5 : -5);
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (isOledStageMode) {
          onPreviousSource();
          return;
        }
        if (tvFocusArea === 'playerControls' && tvPlayerControls.length > 0) {
          setTvPlayerControlIndex((prev) => (prev + 1) % tvPlayerControls.length);
        } else if (tvFocusArea === 'categories' && tvCategoryOptions.length > 0) {
          setTvCategoryIndex((prev) => (prev + 1) % tvCategoryOptions.length);
        } else if (tvFocusArea === 'sources' && tvNavigableSources.length > 0) {
          const currentIndex = tvNavigableSources.findIndex(
            (source) => source.id === focusedSourceId,
          );
          const safeIndex = currentIndex >= 0 ? currentIndex : 0;
          const nextIndex = (safeIndex + 1) % tvNavigableSources.length;
          setFocusedSourceId(tvNavigableSources[nextIndex].id);
        } else {
          moveArea(1);
        }
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (isOledStageMode) {
          onNextSource();
          return;
        }
        if (tvFocusArea === 'playerControls' && tvPlayerControls.length > 0) {
          setTvPlayerControlIndex(
            (prev) => (prev - 1 + tvPlayerControls.length) % tvPlayerControls.length,
          );
        } else if (tvFocusArea === 'categories' && tvCategoryOptions.length > 0) {
          setTvCategoryIndex(
            (prev) => (prev - 1 + tvCategoryOptions.length) % tvCategoryOptions.length,
          );
        } else if (tvFocusArea === 'sources' && tvNavigableSources.length > 0) {
          const currentIndex = tvNavigableSources.findIndex(
            (source) => source.id === focusedSourceId,
          );
          const safeIndex = currentIndex >= 0 ? currentIndex : 0;
          const previousIndex =
            (safeIndex - 1 + tvNavigableSources.length) % tvNavigableSources.length;
          setFocusedSourceId(tvNavigableSources[previousIndex].id);
        } else {
          moveArea(-1);
        }
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (tvFocusArea === 'playerControls' && seekVideoBy(5)) {
          return;
        }
        focusRightPanel();
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (tvFocusArea === 'playerControls' && seekVideoBy(-5)) {
          return;
        }
        focusLeftPanel();
      }

      if (event.key === 'Enter' || event.key === ' ') {
        if (digitBufferRef.current !== '') return;
        event.preventDefault();
        if (tvFocusArea === 'categories') {
          const option = tvCategoryOptions[tvCategoryIndex];
          if (option) {
            onSelectCategoryFilter(option.value);
          }
          return;
        }

        if (tvFocusArea === 'sources') {
          const currentIndex = tvNavigableSources.findIndex(
            (source) => source.id === focusedSourceId,
          );
          const safeIndex = currentIndex >= 0 ? currentIndex : 0;
          const targetSource = tvNavigableSources[safeIndex];
          if (targetSource) {
            onSelectSource(targetSource.id);
          }
          return;
        }

        const control = tvPlayerControls[tvPlayerControlIndex];
        if (control) {
          activateTvControl(control.key);
        }
      }
    }

    window.addEventListener('keydown', handleTvKeyNavigation);
    return () => window.removeEventListener('keydown', handleTvKeyNavigation);
  }, [
    isTvMode,
    canViewContent,
    isOledStageMode,
    exitOledStageMode,
    toggleOledStageMode,
    tvNavigableSources,
    focusedSourceId,
    tvFocusArea,
    tvCategoryOptions,
    tvCategoryIndex,
    tvPlayerControls,
    tvPlayerControlIndex,
    playbackMode,
    videoRef,
    openLeftPanel,
    onSelectCategoryFilter,
    onSelectSource,
    onToggleAutoSwitch,
    onCycleVariant,
    onReloadSource,
    onNextSource,
    onPreviousSource,
    onToggleFullscreen,
  ]);

  return {
    isTvMode,
    toggleTvMode,
    focusedSourceId,
    setFocusedSourceId,
    tvFocusArea,
    setTvFocusArea,
    tvCategoryIndex,
    setTvCategoryIndex,
    tvPlayerControlIndex,
    setTvPlayerControlIndex,
    channelNumberOsd,
  };
}
