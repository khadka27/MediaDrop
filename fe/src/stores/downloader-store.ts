'use client';

import { create } from 'zustand';
import {
  AudioBitrate,
  DownloadJobDto,
  MediaKind,
  MediaMetadataDto,
  OutputFormat,
  PlatformSlug,
  PreviewDto,
  ProgressEventDto,
} from '@mediadrop/shared';

export type DownloaderFlowState =
  | 'initial'
  | 'analyzing'
  | 'metadata_ready'
  | 'error'
  | 'downloading'
  | 'completed';

interface DownloaderState {
  url: string;
  selectedPlatform: PlatformSlug | 'all';
  activeTab: MediaKind;
  selectedFormatId: string;
  outputFormat: OutputFormat;
  audioBitrate: AudioBitrate;
  includeSubtitles: boolean;
  subtitleLang: string;
  authorizedConfirmed: boolean;
  advancedOpen: boolean;

  flowState: DownloaderFlowState;
  errorCode: string | null;
  errorMessage: string | null;

  analysis: MediaMetadataDto | null;
  preview: PreviewDto | null;
  previewLoading: boolean;
  downloadJob: DownloadJobDto | null;
  liveProgress: ProgressEventDto | null;

  setUrl: (url: string) => void;
  setSelectedPlatform: (platform: PlatformSlug | 'all') => void;
  setActiveTab: (tab: MediaKind) => void;
  setSelectedFormatId: (id: string) => void;
  setOutputFormat: (fmt: OutputFormat) => void;
  setAudioBitrate: (bitrate: AudioBitrate) => void;
  setIncludeSubtitles: (val: boolean) => void;
  setSubtitleLang: (lang: string) => void;
  setAuthorizedConfirmed: (val: boolean) => void;
  setAdvancedOpen: (val: boolean) => void;
  setAnalysis: (analysis: MediaMetadataDto | null) => void;
  setPreview: (preview: PreviewDto | null) => void;
  setPreviewLoading: (loading: boolean) => void;
  setDownloadJob: (job: DownloadJobDto | null) => void;
  setLiveProgress: (ev: ProgressEventDto | null) => void;
  setFlowState: (state: DownloaderFlowState) => void;
  setError: (code: string | null, message: string | null) => void;
  reset: () => void;
}

export const useDownloaderStore = create<DownloaderState>((set) => ({
  url: '',
  selectedPlatform: 'all',
  activeTab: 'video',
  selectedFormatId: '',
  outputFormat: 'mp4',
  audioBitrate: 192,
  includeSubtitles: false,
  subtitleLang: '',
  authorizedConfirmed: true,
  advancedOpen: false,

  flowState: 'initial',
  errorCode: null,
  errorMessage: null,

  analysis: null,
  preview: null,
  previewLoading: false,
  downloadJob: null,
  liveProgress: null,

  setUrl: (url) => set({ url }),
  setSelectedPlatform: (selectedPlatform) => set({ selectedPlatform }),
  setActiveTab: (activeTab) =>
    set((state) => {
      if (activeTab === 'audio') {
        const audioFormats = state.analysis?.formats.filter((f) => f.kind === 'audio') || [];
        return {
          activeTab,
          outputFormat: ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg'].includes(state.outputFormat)
            ? state.outputFormat
            : 'mp3',
          selectedFormatId: audioFormats[0]?.id || state.selectedFormatId,
        };
      }
      if (activeTab === 'thumbnail') {
        return {
          activeTab,
          outputFormat: 'jpg',
        };
      }
      const videoFormats = state.analysis?.formats.filter((f) => f.kind === 'video') || [];
      return {
        activeTab,
        outputFormat: ['mp4', 'webm', 'mkv', 'mov'].includes(state.outputFormat)
          ? state.outputFormat
          : 'mp4',
        selectedFormatId:
          state.analysis?.recommendedFormatId || videoFormats[0]?.id || state.selectedFormatId,
      };
    }),
  setSelectedFormatId: (selectedFormatId) => set({ selectedFormatId }),
  setOutputFormat: (outputFormat) => set({ outputFormat }),
  setAudioBitrate: (audioBitrate) => set({ audioBitrate }),
  setIncludeSubtitles: (includeSubtitles) => set({ includeSubtitles }),
  setSubtitleLang: (subtitleLang) => set({ subtitleLang }),
  setAuthorizedConfirmed: (authorizedConfirmed) => set({ authorizedConfirmed }),
  setAdvancedOpen: (advancedOpen) => set({ advancedOpen }),
  setAnalysis: (analysis) =>
    set({
      analysis,
      selectedFormatId: analysis?.recommendedFormatId || analysis?.formats[0]?.id || '',
      subtitleLang: analysis?.subtitles[0]?.lang || '',
    }),
  setPreview: (preview) => set({ preview }),
  setPreviewLoading: (previewLoading) => set({ previewLoading }),
  setDownloadJob: (downloadJob) => set({ downloadJob }),
  setLiveProgress: (liveProgress) => set({ liveProgress }),
  setFlowState: (flowState) => set({ flowState }),
  setError: (errorCode, errorMessage) =>
    set({
      flowState: errorCode || errorMessage ? 'error' : 'initial',
      errorCode,
      errorMessage,
    }),
  reset: () =>
    set({
      url: '',
      activeTab: 'video',
      selectedFormatId: '',
      outputFormat: 'mp4',
      audioBitrate: 192,
      includeSubtitles: false,
      flowState: 'initial',
      errorCode: null,
      errorMessage: null,
      analysis: null,
      preview: null,
      previewLoading: false,
      downloadJob: null,
      liveProgress: null,
    }),
}));
