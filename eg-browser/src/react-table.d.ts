import type {
  UsePaginationInstanceProps,
  UsePaginationState,
  UseSortByColumnProps,
} from "react-table";

// react-table v7 exposes plugin fields through declaration merging.
declare module "react-table" {
  interface TableState<D extends object> extends UsePaginationState<D> {}
  interface TableInstance<D extends object> extends UsePaginationInstanceProps<D> {}
  interface ColumnInstance<D extends object> extends UseSortByColumnProps<D> {}
}
