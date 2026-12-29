import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { readSearchParams } from './searchParams.js';

const route = getRouteApi('/_results');
const PAUSE = 300;

export function SearchBox() {
  const { q = '' } = route.useSearch();
  const navigate = useNavigate();
  const [text, setText] = useState(q);
  // The words last taken from, or put in, the address.
  const [settled, setSettled] = useState(q);
  const [seen, setSeen] = useState(q);
  // One entry in the browser's history per search, not one per pause in the typing.
  const hasEntry = useRef(false);

  // The address changed: by us, or by Back, Forward or "Clear search".
  if (q !== seen) {
    setSeen(q);
    if (q !== settled) {
      setText(q);
      setSettled(q);
    }
  }

  const words = text.trim();
  const search = useCallback(() => {
    if (words === settled) return;
    setSettled(words);
    const replace = hasEntry.current;
    hasEntry.current = true;
    void navigate({ to: '.', search: (old) => readSearchParams({ ...old, q: words }), replace });
  }, [words, settled, navigate]);

  useEffect(() => {
    const timer = setTimeout(search, PAUSE);
    return () => clearTimeout(timer);
  }, [search]);

  function submit(event: FormEvent) {
    event.preventDefault();
    search();
  }

  return (
    <form
      role="search"
      onSubmit={submit}
      className="order-last flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-field bg-card px-3.5 text-muted focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-accent sm:order-none sm:w-auto sm:max-w-xl sm:flex-1"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4.5 flex-none">
        <path
          d="M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16.5 16.5 21 21"
          className="fill-none stroke-current"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
      <input
        type="search"
        aria-label="Search by title, company or keyword"
        placeholder="Title, company or keyword"
        maxLength={200}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onFocus={() => (hasEntry.current = false)}
        className="min-w-0 flex-1 bg-transparent py-2 text-base text-ink outline-none placeholder:text-muted"
      />
    </form>
  );
}
