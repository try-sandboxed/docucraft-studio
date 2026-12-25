import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';

export default function DropZone({
  onFiles,
  multiple = false,
  accept = 'application/pdf,.pdf',
  title = 'Drop your PDF here',
  subtitle = 'or click to browse from your device',
  buttonLabel = 'Choose PDF file',
  disabled = false,
  compact = false,
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (fileList) => {
    if (disabled || !fileList?.length) return;
    const files = Array.from(fileList);
    onFiles(multiple ? files : [files[0]]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      className={`group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition ${
        compact ? 'px-4 py-7' : 'px-6 py-12 sm:py-14'
      } ${
        isDragging
          ? 'border-studio-500 bg-studio-50 ring-4 ring-studio-200/70'
          : 'border-zinc-300 bg-white hover:border-studio-500 hover:bg-stone-50/80'
      } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl transition ${
          isDragging
            ? 'bg-studio-600 text-white'
            : 'bg-zinc-900 text-studio-400 group-hover:bg-studio-600 group-hover:text-white'
        }`}
      >
        <Upload className="h-5 w-5" />
      </div>

      <p className="text-base font-bold text-zinc-900 sm:text-lg">{title}</p>
      <p className="mt-1 text-xs text-zinc-500 sm:text-sm">{subtitle}</p>

      <span className="mt-5 inline-flex items-center rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition group-hover:bg-studio-600">
        {buttonLabel}
      </span>
    </div>
  );
}
