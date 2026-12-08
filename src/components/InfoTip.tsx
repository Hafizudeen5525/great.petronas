import React from 'react';
import { Info } from 'lucide-react';

interface InfoTipProps {
  text: string;
  align?: 'left' | 'right';
}

export const InfoTip: React.FC<InfoTipProps> = ({ text, align = 'left' }) => {
  return (
    <span className="relative inline-flex items-center group">
      <button
        type="button"
        aria-label={text}
        className="text-slate-400 hover:text-slate-600 focus:text-slate-700 focus:outline-none rounded-full p-0.5 transition-colors cursor-help"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full mb-2 z-40 w-60 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-normal leading-snug px-2.5 py-2 shadow-lg ${
          align === 'right' ? 'right-0' : 'left-0'
        }`}
      >
        {text}
      </span>
    </span>
  );
};
