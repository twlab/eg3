import { ChevronRightIcon } from "@heroicons/react/16/solid";
import { useNavigation } from "../../core-navigation/NavigationStack";

export default function DescriptiveNavigationLink({
  title,
  description,
  path,
  onClick,
  params,
  compact = false,
  icon: Icon,
}: {
  title: string;
  description?: string;
  path?: string;
  onClick?: () => void;
  params?: Record<string, string>;
  compact?: boolean;
  icon?: typeof ChevronRightIcon;
}) {
  const { push } = useNavigation();

  const handleClick = () => {
    if (path) {
      push({ path, params });
    } else if (onClick) {
      onClick();
    }
  };

  if (compact) {
    return (
      <button type="button" className="eg-menu-row" title={description} onClick={handleClick}>
        {Icon && <Icon className="eg-menu-icon" aria-hidden="true" />}
        <span>{title}</span>
        <ChevronRightIcon className="eg-menu-arrow" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className="text-primary flex flex-row gap-2 bg-secondary dark:bg-dark-secondary p-2 rounded-xl justify-between items-center cursor-pointer"
      onClick={handleClick}
    >
      <div className="flex flex-col gap-1">
        <h1 className="text-sm text-primary dark:text-dark-primary">{title}</h1>
        {description && (
          <p className="text-sm dark:text-dark-primary">{description}</p>
        )}
      </div>
      <div>
        <ChevronRightIcon className="size-6 text-primary dark:text-dark-primary" />
      </div>
    </div>
  );
}
