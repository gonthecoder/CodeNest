import { useState, type FormEvent } from 'react';

/** Search box plus page number for the admin lists; a new search always starts on page 1. */
export function useSearchPaging() {
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearch(searchDraft.trim());
    setPage(1);
  };
  const clearSearch = () => {
    setSearchDraft('');
    setSearch('');
    setPage(1);
  };
  return {
    searchDraft,
    setSearchDraft,
    search,
    page,
    setPage,
    submitSearch,
    clearSearch,
  };
}
