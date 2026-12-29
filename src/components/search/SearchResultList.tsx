"use client";

import { SearchResultRow } from "@/components/search/SearchResultRow";
import type { SearchResult } from "@/lib/search-api";

type SearchResultListProps = {
  results: SearchResult[];
  highlight: number;
  showFolderLabel: boolean;
  onSelect: (result: SearchResult) => void;
  onHighlight: (index: number) => void;
  onOpenFolder?: () => void;
};

const isPossible = (result: SearchResult | undefined) =>
  Boolean(result?.matched_via.includes("possible"));

/** Results in order, with the weaker ones under their own heading. */
export function SearchResultList({
  results,
  highlight,
  showFolderLabel,
  onSelect,
  onHighlight,
  onOpenFolder,
}: SearchResultListProps) {
  return (
    <ul>
      {results.map((result, index) => {
        const startsPossible =
          isPossible(result) && !isPossible(results[index - 1]);
        return (
          <li key={result.note_id}>
            {startsPossible ? (
              <h3 className="px-3 pb-1 pt-5 text-[11px] font-medium text-muted-subtle">
                Might be related
              </h3>
            ) : index > 0 ? (
              <div className="ml-3 border-t border-border-subtle" aria-hidden />
            ) : null}
            <SearchResultRow
              result={result}
              index={index}
              selected={index === highlight}
              showFolderLabel={showFolderLabel}
              onSelect={() => onSelect(result)}
              onHover={() => onHighlight(index)}
              onOpenFolder={onOpenFolder}
            />
          </li>
        );
      })}
    </ul>
  );
}
