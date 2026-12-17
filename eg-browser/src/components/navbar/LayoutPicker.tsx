import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  selectClassicLayout,
  setClassicLayout,
} from "@/lib/redux/slices/settingsSlice";

export default function LayoutPicker() {
  const classic = useAppSelector(selectClassicLayout);
  const dispatch = useAppDispatch();
  return (
    <label className="flex items-center justify-between gap-2 text-primary dark:text-dark-primary">
      Layout
      <select
        className="cursor-pointer rounded border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-dark-surface"
        value={classic ? "classic" : "compact"}
        onChange={(event) =>
          dispatch(setClassicLayout(event.target.value === "classic"))
        }
      >
        <option value="classic">Classic</option>
        <option value="compact">Compact</option>
      </select>
    </label>
  );
}
