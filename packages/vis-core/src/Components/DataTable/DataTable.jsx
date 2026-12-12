import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Select from "react-select";
import { useCompactSelectStyles } from "utils/selectStyles";
import { useDebounced } from "hooks/useDebounced";
import { usePersistentState } from "hooks/usePersistentState";

import {
  CompactClearIndicator,
  CompactDropdownIndicator,
  CompactValueContainer,
} from "./CompactSelectParts";

import {
  AssistiveText,
  CellInner,
  ClearBtn,
  FilteredCountText,
  FilterInputWrap,
  FilterRowCell,
  HeaderLabel,
  InlineWarningWrap,
  MeasureHost,
  ResizerButton,
  ScrollX,
  RowSelectCheckbox,
  SelectHeaderCheckbox,
  SelectHeaderInner,
  SelectHeaderLabel,
  StyledTable,
  TablePane,
  TableTopBar,
  TableTopBarCenter,
  TableTopBarLeft,
  TableTopBarRight,
  Td,
  Th,
  ThInner,
  Tr,
} from "./DataTable.styles";

import {
  computeReasonableWrapWidthsPx,
  makeTextMeasurer,
  mergeExpandOnly,
  splitWords,
} from "utils/dataTableSizing";
import { AppButton } from "Components/AppButton";
import { WarningBox } from "Components/MessageBox";

/**
 * @typedef {Object} DataTableColumn
 * @property {string} accessor - Object key used to read a cell value from each row.
 * @property {string} header - Display label for the column header.
 * @property {'text'|'number'} [type] - Affects alignment and sizing heuristics.
 * @property {{type:'dropdown'|'text'|'none'}} [filter] - Filter UI type for the column.
 */

/**
 * @typedef {Object} DataTableProps
 * @property {DataTableColumn[]} columns
 * @property {any[]} data
 * @property {string} clickableAccessor - Row key; true values indicate rows are selectable/clickable.
 * @property {(id: string|number, nextSelected: boolean) => void} onToggleSelect
 * @property {Set<string|number>} selectedIds
 * @property {(next: Set<string|number>) => void} setSelectedIds
 * @property {string} [rowIdAccessor='id'] - Row key used as the row identifier.
 * @property {string} [storageKey='dataTable.columnWidths'] - Base key for persisted column widths.
 * @property {number} [autoFitSampleSize=200] - Number of visible rows sampled for sizing heuristics.
 * @property {Record<string, number>} [perColumnMaxPx] - Optional max width override per accessor.
 * @property {string} [caption] - Optional table caption (visually hidden) for screen readers.
 */

/**
 * Filterable, selectable table with persistent column widths and drag-to-resize.
 *
 * Accessibility:
 * - Resizer controls support mouse drag, Enter to auto-fit, and keyboard resizing:
 *   - Left/Right: 10px
 *   - Shift+Left/Shift+Right: 50px
 *   - Home: minimum width
 *   - End: maximum width
 *
 * @param {DataTableProps} props
 * @returns {JSX.Element}
 */
export function DataTable({
  columns,
  data,
  clickableAccessor,
  onToggleSelect,
  selectedIds,
  setSelectedIds,
  rowIdAccessor = "id",
  storageKey = "dataTable.columnWidths",
  autoFitSampleSize = 200,
  perColumnMaxPx,
  caption,
}) {
  const compactStyles = useCompactSelectStyles();

  const tableId = useMemo(
    () => `datatable-${Math.random().toString(36).slice(2)}`,
    []
  );
  const resizeHelpId = `${tableId}-resize-help`;

  const MIN_COL_WIDTH_PX = 30;
  const DEFAULT_MAX_COL_WIDTH_PX = 520;
  const SELECT_COL_WIDTH_PX = 90;

  const HEADER_RESIZER_OVERHEAD_PX = 28; // resizer + gap + divider + conservative buffer

  /** @type {React.MutableRefObject<HTMLInputElement|null>} */
  const selectAllRef = useRef(null);
  /** @type {React.MutableRefObject<HTMLTableElement|null>} */
  const tableRef = useRef(null);
  /** @type {React.MutableRefObject<HTMLDivElement|null>} */
  const measureHostRef = useRef(null);

  const [colWidthsPx, setColWidthsPx] = usePersistentState(`${storageKey}.px`, {});
  const [colMinWidthsPx, setColMinWidthsPx] = useState({});
  const [localInputs, setLocalInputs] = useState({});
  const colFilters = useDebounced(localInputs, 200);

  const didInitialAutoSizeRef = useRef(false);

  useEffect(() => {
    if (!measureHostRef.current || !tableRef.current) return;

    measureHostRef.current.innerHTML = "";
    const { measureOneLinePx } = makeTextMeasurer(measureHostRef.current, tableRef.current);

    /** @type {Record<number, number>} */
    const next = {};
    for (let i = 0; i < columns.length; i += 1) {
      const c = columns[i];
      const maxW = perColumnMaxPx?.[c.accessor] ?? DEFAULT_MAX_COL_WIDTH_PX;

      let longest = "";
      for (const w of splitWords(c.header)) if (w.length > longest.length) longest = w;

      const overhead = i < columns.length - 1 ? HEADER_RESIZER_OVERHEAD_PX : 0;
      const minW = Math.ceil(measureOneLinePx(longest, true) + overhead);
      next[i] = Math.max(MIN_COL_WIDTH_PX, Math.min(maxW, minW));
    }

    setColMinWidthsPx(next);
  }, [columns, perColumnMaxPx]);

  useEffect(() => {
    // Clamp any persisted widths that are now below the calculated per-column minimum.
    // (Prevents legacy saved widths from causing header clipping.)
    if (!colMinWidthsPx || Object.keys(colMinWidthsPx).length === 0) return;

    setColWidthsPx((prev) => {
      let changed = false;
      const next = { ...prev };

      Object.entries(colMinWidthsPx).forEach(([idxStr, minW]) => {
        const idx = Number(idxStr);
        const prevW = prev?.[idx];
        if (prevW != null && prevW < minW) {
          next[idx] = minW;
          changed = true;
        }
      });

      return changed ? next : prev;
    });
  }, [colMinWidthsPx, setColWidthsPx]);

  const getMinWidthPx = useCallback(
    (idx) => colMinWidthsPx?.[idx] ?? MIN_COL_WIDTH_PX,
    [colMinWidthsPx]
  );

  const columnOptions = useMemo(() => {
    /** @type {Record<string, Array<{value:any,label:string}>>} */
    const map = {};

    columns.forEach((c) => {
      if (c.filter?.type !== "dropdown") return;

      const uniq = Array.from(
        new Set(data.map((r) => r[c.accessor]).filter((v) => v != null))
      ).sort((a, b) =>
        String(a).localeCompare(String(b), undefined, {
          numeric: true,
          sensitivity: "base",
        })
      );

      map[c.accessor] = uniq.map((v) => ({ value: v, label: String(v) }));
    });

    return map;
  }, [columns, data]);

  const filtered = useMemo(() => {
    const activeEntries = Object.entries(colFilters).filter(([_, v]) =>
      Array.isArray(v) ? v.length > 0 : v !== "" && v != null
    );
    if (activeEntries.length === 0) return data;

    return data.filter((row) =>
      activeEntries.every(([accessor, filterVal]) => {
        const col = columns.find((c) => c.accessor === accessor);
        if (!col || col.filter?.type === "none") return true;

        const cell = row[accessor];

        if (col.filter?.type === "dropdown") {
          const vals = Array.isArray(filterVal) ? filterVal : [filterVal];
          return vals.includes(cell);
        }

        return String(cell ?? "")
          .toLowerCase()
          .includes(String(filterVal).toLowerCase());
      })
    );
  }, [data, colFilters, columns]);

  const visibleEligibleIds = useMemo(
    () => filtered.filter((r) => r[clickableAccessor]).map((r) => r[rowIdAccessor]),
    [filtered, clickableAccessor, rowIdAccessor]
  );

  const selectedEligibleCount = useMemo(
    () => visibleEligibleIds.filter((id) => selectedIds.has(id)).length,
    [visibleEligibleIds, selectedIds]
  );

  useEffect(() => {
    if (!selectAllRef.current) return;

    selectAllRef.current.indeterminate =
      selectedEligibleCount > 0 && selectedEligibleCount < visibleEligibleIds.length;
  }, [selectedEligibleCount, visibleEligibleIds.length]);

  /**
   * Selects or deselects all currently visible + eligible rows.
   *
   * @returns {void}
   */
  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allSelected = selectedEligibleCount === visibleEligibleIds.length;

    if (allSelected) visibleEligibleIds.forEach((id) => next.delete(id));
    else visibleEligibleIds.forEach((id) => next.add(id));

    setSelectedIds(next);
  };

  /**
   * Recomputes and overwrites all column widths from the current filtered rows.
   * Accounts for available container width and expands columns proportionally if space allows.
   *
   * @returns {void}
   */
  const resetWidths = useCallback(() => {
    if (!measureHostRef.current || !tableRef.current) return;

    measureHostRef.current.innerHTML = "";
    const { measureOneLinePx, measureHeaderTwoLineWidthPx } = makeTextMeasurer(
      measureHostRef.current,
      tableRef.current
    );

    const baseWidths = computeReasonableWrapWidthsPx({
      columns,
      filteredRows: filtered,
      autoFitSampleSize,
      measureOneLinePx,
      measureHeaderTwoLineWidthPx,
      perColumnMaxPx,
    });

    // Get available width from parent container
    const container = tableRef.current.parentElement;
    if (container) {
      const availableWidth = container.clientWidth;
      const selectColWidth = SELECT_COL_WIDTH_PX;
      
      // Calculate total base width (without spacer)
      const totalBaseWidth = Object.values(baseWidths).reduce((sum, w) => sum + w, 0);
      const totalWithSelect = totalBaseWidth + selectColWidth;
      
      // Add a small buffer (5px) to prevent rounding issues causing overflow
      const buffer = 5;
      
      // If we have extra space, distribute it proportionally
      if (totalWithSelect < availableWidth - buffer) {
        const extraSpace = availableWidth - totalWithSelect - buffer;
        const scaleFactor = (totalBaseWidth + extraSpace) / totalBaseWidth;
        
        const expanded = {};
        columns.forEach((_, idx) => {
          const baseW = baseWidths[idx] ?? 160;
          const maxW = perColumnMaxPx?.[columns[idx]?.accessor] ?? DEFAULT_MAX_COL_WIDTH_PX;
          expanded[idx] = Math.min(maxW, Math.floor(baseW * scaleFactor));
        });
        
        setColWidthsPx(expanded);
        return;
      }
    }

    setColWidthsPx(baseWidths);
  }, [autoFitSampleSize, columns, filtered, perColumnMaxPx, setColWidthsPx]);

  /**
   * Ensures the current widths are sufficient for the filtered content by
   * expanding columns as needed (never shrinking).
   *
   * @returns {void}
   */
  const ensureWidthsFitFiltered = useCallback(() => {
    if (!measureHostRef.current || !tableRef.current) return;

    measureHostRef.current.innerHTML = "";
    const { measureOneLinePx, measureHeaderTwoLineWidthPx } = makeTextMeasurer(
      measureHostRef.current,
      tableRef.current
    );

    const required = computeReasonableWrapWidthsPx({
      columns,
      filteredRows: filtered,
      autoFitSampleSize,
      measureOneLinePx,
      measureHeaderTwoLineWidthPx,
      perColumnMaxPx,
    });

    setColWidthsPx((prev) => mergeExpandOnly(prev, required, columns.length));
  }, [autoFitSampleSize, columns, filtered, perColumnMaxPx, setColWidthsPx]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!didInitialAutoSizeRef.current) {
        didInitialAutoSizeRef.current = true;
        resetWidths();
        return;
      }

      ensureWidthsFitFiltered();
    });

    return () => cancelAnimationFrame(id);
  }, [resetWidths, ensureWidthsFitFiltered]);

  // Respond to window resize - but ensure we don't shrink below content requirements
  const handleResize = useCallback(() => {
    if (!measureHostRef.current || !tableRef.current) return;

    measureHostRef.current.innerHTML = "";
    const { measureOneLinePx, measureHeaderTwoLineWidthPx } = makeTextMeasurer(
      measureHostRef.current,
      tableRef.current
    );

    const requiredWidths = computeReasonableWrapWidthsPx({
      columns,
      filteredRows: filtered,
      autoFitSampleSize,
      measureOneLinePx,
      measureHeaderTwoLineWidthPx,
      perColumnMaxPx,
    });

    // Get available width from parent container
    const container = tableRef.current.parentElement;
    if (container) {
      const availableWidth = container.clientWidth;
      const selectColWidth = SELECT_COL_WIDTH_PX;

      // Calculate total required width (without spacer)
      const totalRequiredWidth = Object.values(requiredWidths).reduce((sum, w) => sum + w, 0);
      const totalWithSelect = totalRequiredWidth + selectColWidth;

      // Add a small buffer (2px) to prevent rounding issues causing overflow
      const buffer = 2;

      // If we have extra space, distribute it proportionally
      if (totalWithSelect < availableWidth - buffer) {
        const extraSpace = availableWidth - totalWithSelect - buffer;
        const scaleFactor = (totalRequiredWidth + extraSpace) / totalRequiredWidth;

        const expanded = {};
        columns.forEach((_, idx) => {
          const requiredW = requiredWidths[idx] ?? 160;
          const maxW = perColumnMaxPx?.[columns[idx]?.accessor] ?? DEFAULT_MAX_COL_WIDTH_PX;
          expanded[idx] = Math.min(maxW, Math.floor(requiredW * scaleFactor));
        });

        setColWidthsPx(expanded);
        return;
      }
    }

    // If container is narrower, use required widths (will cause horizontal scroll)
    setColWidthsPx(requiredWidths);
  }, [autoFitSampleSize, columns, filtered, perColumnMaxPx, setColWidthsPx]);

  useEffect(() => {
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [handleResize]);
  /* ---------------------------- Drag column resizing ---------------------------- */

  /**
   * @type {React.MutableRefObject<null | {startX: number, idx: number, startW: number}>}
   */
  const dragStateRef = useRef(null);

  /**
   * @param {MouseEvent} e
   * @returns {void}
   */
  const onMouseMove = (e) => {
    const ds = dragStateRef.current;
    if (!ds) return;

    const deltaPx = e.clientX - ds.startX;
    const minW = getMinWidthPx(ds.idx);
    const nextW = Math.max(minW, Math.round(ds.startW + deltaPx));
    setColWidthsPx((prev) => ({ ...prev, [ds.idx]: nextW }));
  };

  /**
   * @returns {void}
   */
  const onMouseUp = () => {
    dragStateRef.current = null;
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  };

  /**
   * @param {React.MouseEvent<HTMLButtonElement>} e
   * @param {number} idx
   * @returns {void}
   */
  const onResizerMouseDown = (e, idx) => {
    const startW = colWidthsPx[idx] ?? 160;
    dragStateRef.current = { startX: e.clientX, idx, startW };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    e.preventDefault();
  };

  /**
   * Auto-fits a single column using the same deterministic sizing heuristic as reset.
   *
   * @param {number} i
   * @returns {void}
   */
  const autoFitColumn = useCallback(
    (i) => {
      if (!measureHostRef.current || !tableRef.current) return;

      measureHostRef.current.innerHTML = "";
      const { measureOneLinePx, measureHeaderTwoLineWidthPx } = makeTextMeasurer(
        measureHostRef.current,
        tableRef.current
      );

      const all = computeReasonableWrapWidthsPx({
        columns,
        filteredRows: filtered,
        autoFitSampleSize,
        measureOneLinePx,
        measureHeaderTwoLineWidthPx,
        perColumnMaxPx,
      });

      setColWidthsPx((prev) => ({ ...prev, [i]: all[i] ?? prev[i] ?? 160 }));
    },
    [autoFitSampleSize, columns, filtered, perColumnMaxPx, setColWidthsPx]
  );

  /**
   * Updates a single column width (clamped to min/max).
   *
   * @param {number} idx
   * @param {(prevWidth: number) => number} computeNext
   * @returns {void}
   */
  const updateColumnWidth = (idx, computeNext) => {
    const maxW =
      perColumnMaxPx?.[columns[idx]?.accessor] ?? DEFAULT_MAX_COL_WIDTH_PX;
    const minW = getMinWidthPx(idx);

    setColWidthsPx((prev) => {
      const prevW = prev?.[idx] ?? 160;
      const nextW = Math.max(minW, Math.min(maxW, computeNext(prevW)));
      return { ...prev, [idx]: nextW };
    });
  };

  /**
   * @param {React.KeyboardEvent<HTMLButtonElement>} e
   * @param {number} i
   * @returns {void}
   */
  const onResizerKeyDown = (e, i) => {
    const step = e.shiftKey ? 50 : 10;
    const maxW =
      perColumnMaxPx?.[columns[i]?.accessor] ?? DEFAULT_MAX_COL_WIDTH_PX;
    const minW = getMinWidthPx(i);

    switch (e.key) {
      case "Enter":
        autoFitColumn(i);
        e.preventDefault();
        break;
      case "ArrowLeft":
        updateColumnWidth(i, (w) => w - step);
        e.preventDefault();
        break;
      case "ArrowRight":
        updateColumnWidth(i, (w) => w + step);
        e.preventDefault();
        break;
      case "Home":
        updateColumnWidth(i, () => minW);
        e.preventDefault();
        break;
      case "End":
        updateColumnWidth(i, () => maxW);
        e.preventDefault();
        break;
      default:
        break;
    }
  };

  /**
   * @param {number} idx
   * @returns {{width: string}}
   */
  const getColumnWidthStyle = (idx) => {
    const w = colWidthsPx[idx] ?? 160;
    const minW = getMinWidthPx(idx);
    return { width: `${w}px`, minWidth: `${minW}px` };
  };

  return (
    <TablePane>
      <TableTopBar>
        <TableTopBarLeft>
          <FilteredCountText>Filtered: {filtered.length}</FilteredCountText>
          {/* Screen reader instructions shared by all column resizers. */}
          <AssistiveText id={resizeHelpId}>
            To resize a column: use Left and Right arrow keys. Hold Shift for larger steps.
            Press Home for minimum width and End for maximum width. Press Enter to auto-fit.
          </AssistiveText>
        </TableTopBarLeft>

        <TableTopBarCenter>
          {visibleEligibleIds.length === 0 ? (
            <InlineWarningWrap>
              <WarningBox
                text={`No records selectable (none have accessor "${clickableAccessor}" true)`}
              />
            </InlineWarningWrap>
          ) : null}
        </TableTopBarCenter>

        <TableTopBarRight>
          <AppButton
            type="button"
            onClick={resetWidths}
            title="Reset column widths"
            aria-label="Reset column widths"
          >
            Reset Widths
          </AppButton>
        </TableTopBarRight>
      </TableTopBar>

      <MeasureHost ref={measureHostRef} />

      {/* Focusable so keyboard users can scroll a table wider than its container. */}
      <ScrollX tabIndex={0} role="region" aria-label={caption || "Table"}>
        <StyledTable ref={tableRef} id={tableId}>
          {caption ? (
            <caption>
              <AssistiveText as="span">{caption}</AssistiveText>
            </caption>
          ) : null}

          <colgroup>
            <col style={{ width: `${SELECT_COL_WIDTH_PX}px` }} />
            {columns.map((_, idx) => (
              <col key={idx} style={getColumnWidthStyle(idx)} />
            ))}
            {/* Flex spacer column to fill remaining width */}
            <col style={{ width: "auto" }} />
          </colgroup>

          <thead>
            <tr>
              <Th style={{ width: SELECT_COL_WIDTH_PX }} scope="col">
                <SelectHeaderInner>
                  <SelectHeaderCheckbox
                    ref={selectAllRef}
                    type="checkbox"
                    checked={
                      visibleEligibleIds.length > 0 &&
                      selectedEligibleCount === visibleEligibleIds.length
                    }
                    onChange={toggleSelectAll}
                    aria-label="Select all eligible rows"
                  />
                  <SelectHeaderLabel>Select</SelectHeaderLabel>
                </SelectHeaderInner>
              </Th>

              {columns.map((c, idx) => {
                const widthNow = colWidthsPx[idx] ?? 160;
                const maxW = perColumnMaxPx?.[c.accessor] ?? DEFAULT_MAX_COL_WIDTH_PX;

                return (
                  <Th key={c.accessor} style={getColumnWidthStyle(idx)} scope="col">
                    <ThInner>
                      <HeaderLabel>{c.header}</HeaderLabel>

                      {idx < columns.length - 1 && (
                        <ResizerButton
                          type="button"
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Resize column ${c.header}`}
                          aria-controls={tableId}
                          aria-describedby={resizeHelpId}
                          aria-valuemin={MIN_COL_WIDTH_PX}
                          aria-valuemax={maxW}
                          aria-valuenow={widthNow}
                          title="Drag to resize. Use Left/Right arrows (Shift for larger steps). Enter auto-fits."
                          onMouseDown={(e) => onResizerMouseDown(e, idx)}
                          onDoubleClick={() => autoFitColumn(idx)}
                          onKeyDown={(e) => onResizerKeyDown(e, idx)}
                        />
                      )}
                    </ThInner>
                  </Th>
                );
              })}

              {/* Flex spacer header */}
              <Th style={{ width: "auto" }} scope="col" />
            </tr>

            <tr>
              <FilterRowCell style={{ width: SELECT_COL_WIDTH_PX }} />
              {columns.map((c, idx) => {
                if (c.filter?.type === "dropdown") {
                  const ops = columnOptions[c.accessor] || [];
                  const value = (localInputs[c.accessor] || []).map((v) => ({
                    value: v,
                    label: String(v),
                  }));

                  return (
                    <FilterRowCell
                      key={`f-${c.accessor}`}
                      $numeric={c.type === "number"}
                      style={getColumnWidthStyle(idx)}
                    >
                      <Select
                        aria-label={`Filter ${c.header ?? c.accessor}`}
                        classNamePrefix="rs"
                        isClearable
                        isMulti
                        isSearchable
                        placeholder="Filter"
                        value={value}
                        onChange={(opts) => {
                          const vals = Array.isArray(opts) ? opts.map((o) => o.value) : [];
                          setLocalInputs((prev) => ({
                            ...prev,
                            [c.accessor]: vals,
                          }));
                        }}
                        options={ops}
                        menuPortalTarget={typeof document !== "undefined" ? document.body : null}
                        components={{
                          ValueContainer: CompactValueContainer,
                          MultiValue: () => null,
                          ClearIndicator: CompactClearIndicator,
                          DropdownIndicator: CompactDropdownIndicator,
                          IndicatorSeparator: () => null,
                        }}
                        styles={compactStyles}
                        aria-label={`Filter ${c.header}`}
                      />
                    </FilterRowCell>
                  );
                }

                if (c.filter?.type === "text") {
                  const val = localInputs[c.accessor] ?? "";
                  return (
                    <FilterRowCell
                      key={`f-${c.accessor}`}
                      $numeric={c.type === "number"}
                      style={getColumnWidthStyle(idx)}
                    >
                      <FilterInputWrap>
                        <input
                          style={{
                            width: "100%",
                            fontSize: "0.85rem",
                            padding: "3px 22px 3px 6px",
                            border: "1px solid #ddd",
                            borderRadius: 6,
                            textAlign: c.type === "number" ? "right" : "left",
                            fontFamily: "inherit",
                            boxSizing: "border-box",
                          }}
                          type="text"
                          placeholder="Filter"
                          value={val}
                          onChange={(e) =>
                            setLocalInputs((prev) => ({
                              ...prev,
                              [c.accessor]: e.target.value,
                            }))
                          }
                          aria-label={`Filter ${c.header}`}
                        />
                        {val && (
                          <ClearBtn
                            type="button"
                            aria-label={`Clear filter for ${c.header}`}
                            title={`Clear filter for ${c.header}`}
                            onClick={() =>
                              setLocalInputs((prev) => ({
                                ...prev,
                                [c.accessor]: "",
                              }))
                            }
                          >
                            ×
                          </ClearBtn>
                        )}
                      </FilterInputWrap>
                    </FilterRowCell>
                  );
                }

                return (
                  <FilterRowCell key={`f-${c.accessor}`} style={getColumnWidthStyle(idx)} />
                );
              })}

              {/* Flex spacer filter cell */}
              <FilterRowCell style={{ width: "auto" }} />
            </tr>
          </thead>

          <tbody>
            {filtered.map((row, rIdx) => {
              const id = row[rowIdAccessor];
              const isClickable = Boolean(row[clickableAccessor]);
              const isSelected = selectedIds.has(id);

              return (
                <Tr key={id ?? rIdx} $index={rIdx}>
                  <Td onClick={(e) => e.stopPropagation()} style={{ width: SELECT_COL_WIDTH_PX }}>
                    <RowSelectCheckbox
                      type="checkbox"
                      checked={isSelected}
                      disabled={!isClickable}
                      onChange={() => {
                        if (!isClickable) return;
                        onToggleSelect(id, !isSelected);
                      }}
                      aria-label={`Select row ${String(id)}`}
                    />
                  </Td>

                  {columns.map((c, i) => (
                    <Td
                      key={c.accessor}
                      $numeric={c.type === "number"}
                      data-col={i}
                      style={getColumnWidthStyle(i)}
                      onClick={() => {
                        if (!isClickable) return;
                        onToggleSelect(id, !isSelected);
                      }}
                    >
                      <CellInner>{row[c.accessor]}</CellInner>
                    </Td>
                  ))}

                  {/* Flex spacer body cell */}
                  <Td style={{ width: "auto" }} />
                </Tr>
              );
            })}
          </tbody>
        </StyledTable>
      </ScrollX>
    </TablePane>
  );
}