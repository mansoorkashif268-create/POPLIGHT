/** Where live sound comes from. A native app could add another one here. */
export interface AudioSource {
  supported(): boolean;
  /** Must be called straight from a tap. */
  open(): Promise<MediaStream>;
}

export const SOURCES: Record<'phone' | 'tab', AudioSource> = {
  phone: {
    supported: () => !!navigator.mediaDevices?.getUserMedia,
    open: () => navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    }),
  },
  tab: {
    supported: () => !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|Mobile/.test(navigator.userAgent),
    async open() {
      // Browsers insist on video too. It is never used or stored.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (!stream.getAudioTracks().length) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error('No sound was shared. Choose a tab and switch on "Share tab audio".');
      }
      return stream;
    },
  },
};
