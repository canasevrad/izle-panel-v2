import { Dispatch, RefObject, SetStateAction, useCallback, useEffect, useState } from 'react';
import type {
  CategoryFilter,
  StreamSource,
  TvFocusArea,
  TvPlayerControl,
} from '../types/stream';

type UseTvNavigationParams = {
  canViewContent: boolean;
  isLeftPanelOpen: boolean;
  openLeftPanel: () => void;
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
  onToggleAutoSwitch: () => void;
  onCycleVariant: () => void;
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
};

export function useTvNavigation({
  canViewContent,
  isLeftPanelOpen,
  openLeftPanel,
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
  onToggleAutoSwitch,
  onCycleVariant,
  onReloadSource,
  onPreviousSource,
  onNextSource,
  onToggleFullscreen,
}: UseTvNavigationParams): UseTvNavigationResult {
  const [isTvMode, setIsTvMode] = useState(false);
  const [focusedSourceId, setFocusedSourceId] = useState('');
  const [tvFocusArea, setTvFocusArea] = useState<TvFocusArea>('sources');
  const [tvCategoryIndex, setTvCategoryIndex] = useState(0);
  const [tvPlayerControlIndex, setTvPlayerControlIndex] = useState(0);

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
    if (!isLeftPanelOpen && tvFocusArea !== 'playerControls') {
      setTvFocusArea('playerControls');
    }
  }, [isLeftPanelOpen, tvFocusArea]);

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
    if (!isTvMode || !canViewContent) return;

    function focusLeftPanel() {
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
      if (control === 'reloadSource') {
        onReloadSource();
      }
      if (control === 'previousSource') {
        onPreviousSource();
      }
      if (control === 'nextSource') {
        onNextSource();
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
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.min(target, video.duration);
        } else {
          video.currentTime = target;
        }
        return true;
      } catch {
        return false;
      }
    }

    function handleTvKeyNavigation(event: KeyboardEvent) {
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

      const isNextChannelKey =
        event.key === 'ChannelUp' || event.key === 'PageUp' || event.key === 'MediaTrackNext';
      const isPreviousChannelKey =
        event.key === 'ChannelDown' ||
        event.key === 'PageDown' ||
        event.key === 'MediaTrackPrevious';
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
          setTvFocusArea('sources');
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
  };
}
