/// <reference types="vite/client" />

import type { DetailedHTMLProps, HTMLAttributes } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'midi-player': DetailedHTMLProps<
        HTMLAttributes<HTMLElement>,
        HTMLElement
      > & {
        src?: string;
        'sound-font'?: boolean | string;
        visualizer?: string;
        onDurationChange?: (e: CustomEvent) => void;
        onTimeUpdate?: (e: CustomEvent) => void;
      };
      'midi-visualizer': DetailedHTMLProps<
        HTMLAttributes<HTMLElement>,
        HTMLElement
      > & {
        src?: string;
        type?: string;
      };
    }
  }
}