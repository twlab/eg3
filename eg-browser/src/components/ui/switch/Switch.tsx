import classNames from "clsx";
import { CheckIcon } from "@heroicons/react/24/solid";
import { type ReactNode } from "react";

export default function Switch({
  label,
  checked,
  onChange,
  checkedIcon,
  uncheckedIcon,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  checkedIcon?: ReactNode;
  uncheckedIcon?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      title={label}
      aria-checked={checked}
      className={classNames(
        "flex shrink-0 items-center w-15 p-1 h-8 rounded-full cursor-pointer transition-colors duration-150 motion-reduce:transition-none",
        checked
          ? "bg-blue-600 dark:bg-blue-700"
          : "bg-gray-300 dark:bg-gray-600",
      )}
      onClick={() => onChange(!checked)}
    >
      <span
        className={classNames(
          "rounded-full transition-transform duration-150 motion-reduce:transition-none flex items-center justify-center",
          checked
            ? "bg-white w-6 h-6 translate-x-6"
            : "bg-gray-400 w-5 h-5 translate-x-0.5",
        )}
      >
        {checked
          ? checkedIcon ?? <CheckIcon className="w-4 h-4 text-gray-400" />
          : uncheckedIcon}
      </span>
    </button>
  );
}
