type WebkitPresentationMode = 'inline' | 'picture-in-picture' | 'fullscreen';

type WebkitPipVideoElement = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: WebkitPresentationMode) => boolean;
  webkitSetPresentationMode?: (mode: WebkitPresentationMode) => void;
  webkitPresentationMode?: WebkitPresentationMode;
};

export type TogglePipResult = {
  ok: boolean;
  active: boolean;
  message: string;
};

export function isPipSupported(video?: HTMLVideoElement | null): boolean {
  if (typeof document === 'undefined') return false;

  if (
    document.pictureInPictureEnabled &&
    typeof HTMLVideoElement !== 'undefined' &&
    'requestPictureInPicture' in HTMLVideoElement.prototype
  ) {
    return true;
  }

  const webkitVideo = video as WebkitPipVideoElement | null | undefined;
  if (
    webkitVideo &&
    typeof webkitVideo.webkitSupportsPresentationMode === 'function' &&
    webkitVideo.webkitSupportsPresentationMode('picture-in-picture')
  ) {
    return true;
  }

  return false;
}

export function isVideoInPip(video: HTMLVideoElement | null): boolean {
  if (!video || typeof document === 'undefined') return false;
  if (document.pictureInPictureElement === video) return true;

  const webkitVideo = video as WebkitPipVideoElement;
  return webkitVideo.webkitPresentationMode === 'picture-in-picture';
}

export async function exitVideoPipIfActive(video: HTMLVideoElement | null): Promise<void> {
  if (!video || typeof document === 'undefined') return;

  try {
    if (
      document.pictureInPictureElement === video &&
      typeof document.exitPictureInPicture === 'function'
    ) {
      await document.exitPictureInPicture();
      return;
    }

    const webkitVideo = video as WebkitPipVideoElement;
    if (
      webkitVideo.webkitPresentationMode === 'picture-in-picture' &&
      typeof webkitVideo.webkitSetPresentationMode === 'function'
    ) {
      webkitVideo.webkitSetPresentationMode('inline');
    }
  } catch {
    // Ignore errors if PiP was already closed externally.
  }
}

export async function toggleVideoPip(video: HTMLVideoElement | null): Promise<TogglePipResult> {
  if (!video || typeof document === 'undefined') {
    return {
      ok: false,
      active: false,
      message: 'Kucuk pencere (PiP) icin aktif video oynatici bulunamadi.',
    };
  }

  try {
    if (isVideoInPip(video)) {
      await exitVideoPipIfActive(video);
      return {
        ok: true,
        active: false,
        message: 'Kucuk pencere (PiP) kapatildi.',
      };
    }

    if (video.readyState < 1) {
      return {
        ok: false,
        active: false,
        message: 'Yayin henuz yukleniyor. Goruntu geldikten sonra PiP butonuna tekrar basin.',
      };
    }

    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
      video.disablePictureInPicture = false;
      await video.requestPictureInPicture();
      return {
        ok: true,
        active: true,
        message: 'Kucuk pencere (PiP) acildi. Baska sekmeye gecsen bile yayin ustte kalir.',
      };
    }

    const webkitVideo = video as WebkitPipVideoElement;
    if (
      typeof webkitVideo.webkitSupportsPresentationMode === 'function' &&
      webkitVideo.webkitSupportsPresentationMode('picture-in-picture') &&
      typeof webkitVideo.webkitSetPresentationMode === 'function'
    ) {
      webkitVideo.webkitSetPresentationMode('picture-in-picture');
      return {
        ok: true,
        active: true,
        message: 'Kucuk pencere (PiP) acildi.',
      };
    }

    return {
      ok: false,
      active: false,
      message: 'Tarayiciniz Pencere Icinde Pencere (PiP) ozelligini desteklemiyor.',
    };
  } catch {
    return {
      ok: false,
      active: isVideoInPip(video),
      message: 'Kucuk pencere (PiP) baslatilamadi. Yayinin oynadigindan emin olup tekrar deneyin.',
    };
  }
}
