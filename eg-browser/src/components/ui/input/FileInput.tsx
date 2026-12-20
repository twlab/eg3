import { useRef } from "react";
import { DocumentPlusIcon, FolderOpenIcon } from "@heroicons/react/24/outline";

function FilePicker({
  onFilesChange,
  accept,
  mode = "file",
  className,
  children,
  invalid,
}: {
  onFilesChange: (files: File[]) => void;
  accept?: string;
  mode?: "file" | "files" | "folder";
  className: string;
  children: React.ReactNode;
  invalid?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        type="file"
        className="hidden"
        ref={input}
        accept={accept}
        multiple={mode === "files"}
        {...(mode === "folder" ? { webkitdirectory: "" } : {})}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          if (files.length) onFilesChange(files);
          event.currentTarget.value = "";
        }}
      />
      <button
        type="button"
        className={className}
        aria-invalid={invalid}
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const files = Array.from(event.dataTransfer.files);
          if (!files.length) return;
          if (accept && accept !== "*" && !files[0].name.toLowerCase().endsWith(accept)) return;
          onFilesChange(mode === "file" ? files.slice(0, 1) : files);
        }}
      >
        {children}
      </button>
    </>
  );
}

export function TrackFileInput({
  label, hint, files, invalid, mode = "files", accept, onFilesChange,
}: {
  label: string;
  hint: string;
  files?: File[];
  invalid?: boolean;
  mode?: "file" | "files" | "folder";
  accept?: string;
  onFilesChange: (files: File[]) => void;
}) {
  const Icon = mode === "folder" ? FolderOpenIcon : DocumentPlusIcon;
  return (
    <FilePicker
      className="eg-import-drop"
      mode={mode}
      accept={accept}
      invalid={invalid}
      onFilesChange={onFilesChange}
    >
      <Icon aria-hidden="true" width={21} />
      <span>
        <strong>{label}</strong>
        <span className="eg-import-hint">{hint}</span>
        {files && files.length > 0 && (
          <span aria-live="polite">
            {files.slice(0, 2).map(file => file.name).join(", ")}
            {files.length > 2 && ` and ${files.length - 2} more`}
          </span>
        )}
      </span>
    </FilePicker>
  );
}

export default function FileInput({
  onFileChange,
  accept = "*",
  className = "",
  containerClassName = "mx-auto w-full max-w-md",
  children,
  dragMessage = "Drag and drop a file here",
  clickMessage = "Click to select a file",
  orMessage = "- or -",
}: {
  onFileChange: (file: File | null) => void;
  accept?: string;
  className?: string;
  containerClassName?: string;
  children?: React.ReactNode;
  dragMessage?: string;
  clickMessage?: string;
  orMessage?: string;
}) {
  return (
    <div className={containerClassName}>
      <FilePicker
        accept={accept}
        className={`w-full border-dashed border-1 border-gray-400 rounded-md h-40 flex flex-col items-center justify-center cursor-pointer ${className}`}
        onFilesChange={files => onFileChange(files[0])}
      >
        {children || (
          <>
            <span className="text-primary dark:text-dark-primary">{dragMessage}</span>
            <span className="text-primary/60 dark:text-dark-primary/60">{orMessage}</span>
            <span className="text-primary dark:text-dark-primary">{clickMessage}</span>
          </>
        )}
      </FilePicker>
    </div>
  );
}
