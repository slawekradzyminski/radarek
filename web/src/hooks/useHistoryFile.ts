import { HISTORY_URL } from '../app/config';
import type { HistoryFile } from '../model/history';
import { useJsonFile } from './useJsonFile';

/** The history file, read when the history is open and again after every new data file. */
export function useHistoryFile(open: boolean, version: string): { file: HistoryFile | null; failed: boolean } {
  const { data, failed } = useJsonFile<HistoryFile>(HISTORY_URL, open, version);
  return { file: data, failed };
}
