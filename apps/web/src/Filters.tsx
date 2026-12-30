import {
  defaultSort,
  FAMILIES,
  FAMILY_LABELS,
  LEVEL_LABELS,
  LEVELS,
  PLACES,
  POSTED_WITHIN,
  WORKPLACE_LABELS,
  WORKPLACE_TYPES,
  type Option,
  type Sort,
} from '@radar/shared';
import { useQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useId, useState, type ReactNode } from 'react';
import { payFloorText } from './format.js';
import { floorText, PayAxis, PaySlider } from './pay.js';
import { NO_FILTERS, type SearchParams } from './searchParams.js';
import { Icon, primaryButton, Screen, Select, textButton } from './ui.js';

const route = getRouteApi('/_results');

/** Undefined takes a setting out of the address. */
export type Change = (changes: SearchParams | ((old: SearchParams) => SearchParams)) => void;

interface FilterProps {
  params: SearchParams;
  change: Change;
}

const without = <T,>(list: T[] | undefined, value: T) => list?.filter((item) => item !== value);
const toggled = <T,>(list: T[] = [], value: T) =>
  list.includes(value) ? without(list, value) : [...list, value];

function useCompanies(enabled: boolean) {
  const { api } = route.useRouteContext();
  return useQuery({
    queryKey: ['companies'],
    queryFn: ({ signal }) => api.listCompanies(signal),
    staleTime: 60 * 60 * 1000,
    enabled,
  });
}

const field = 'min-h-11 w-full rounded-control border border-field bg-ground px-3';

export function SortSelect({ params, change, className }: FilterProps & { className: string }) {
  return (
    <Select
      aria-label="Sort"
      value={params.sort ?? defaultSort(params.q)}
      onChange={(event) => change({ sort: event.target.value as Sort })}
      className={className}
    >
      {params.q && <option value="relevance">Best match</option>}
      <option value="newest">Newest first</option>
      <option value="pay">Highest pay</option>
    </Select>
  );
}

/** Workplace and lowest pay are above the list, next to what they change. */
export function FilterFields({ params, change }: FilterProps) {
  const ghostNote = useId();
  return (
    <div className="flex flex-col gap-8">
      <Group title="Where">
        <OptionFinder
          label="Find a state, province or area"
          options={PLACES}
          first={['philly', 'philly_remote', 'toronto', 'CA', 'NY']}
          chosen={params.where}
          toggle={(value) => change((old) => ({ where: toggled(old.where, value) }))}
          nothing="We can't filter by most cities yet. Try the state or province."
        />
      </Group>

      <Group title="Level">
        {LEVELS.map((value) => (
          <Check
            key={value}
            checked={params.level?.includes(value) ?? false}
            onChange={() => change((old) => ({ level: toggled(old.level, value) }))}
          >
            {LEVEL_LABELS[value]}
          </Check>
        ))}
      </Group>

      <Group title="Posted">
        <Select
          aria-label="Posted"
          value={params.posted ?? ''}
          onChange={(event) => change({ posted: Number(event.target.value) || undefined })}
          className="mt-1 mb-1 block text-base wide:text-[15px]"
        >
          <option value="">Any time</option>
          {Object.entries(POSTED_WITHIN).map(([days, label]) => (
            <option key={days} value={days}>
              {label}
            </option>
          ))}
        </Select>
        <Check
          checked={params.ghosts === 'hide'}
          onChange={(checked) => change({ ghosts: checked ? 'hide' : undefined })}
          note={ghostNote}
        >
          Hide possible ghost jobs
        </Check>
        <p id={ghostNote} className="text-sm text-muted">
          Open for 90 days or more, or 45 if reposted.
        </p>
      </Group>

      <MoreFilters params={params} change={change} />
    </div>
  );
}

function WorkplaceFilter({ params, change }: FilterProps) {
  return (
    <Group title="Workplace">
      {WORKPLACE_TYPES.map((value) => (
        <Check
          key={value}
          checked={params.workplace?.includes(value) ?? false}
          onChange={() => change((old) => ({ workplace: toggled(old.workplace, value) }))}
        >
          {WORKPLACE_LABELS[value]}
        </Check>
      ))}
    </Group>
  );
}

/** Whether a lowest pay also leaves out roles that post none. */
export function UnknownPay({ params, change }: FilterProps) {
  if (!params.pay) return null;
  return (
    <Check
      checked={!params.nopay}
      onChange={(checked) => change({ nopay: checked ? undefined : 'hide' })}
    >
      Include roles that don't post pay
    </Check>
  );
}

export const PAY_NOTE =
  "Compared with the top of the posted range, in the posting's own currency (US or Canadian dollars).";

function MoreFilters({ params, change }: FilterProps) {
  const [open, setOpen] = useState(Boolean(params.type || params.company));
  const companies = useCompanies(open);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px] font-semibold">
        <Icon name="more" className={`size-4 ${open ? 'rotate-90' : ''}`} />
        More filters
      </summary>
      <div className="mt-4 flex flex-col gap-8">
        <Group title="Role type">
          {FAMILIES.map((value) => (
            <Check
              key={value}
              checked={params.type?.includes(value) ?? false}
              onChange={() => change((old) => ({ type: toggled(old.type, value) }))}
            >
              {FAMILY_LABELS[value]}
            </Check>
          ))}
        </Group>
        <Group title="Company">
          {companies.isError ? (
            <p role="alert" className="text-sm">
              We couldn't load the companies.{' '}
              <button type="button" className={textButton} onClick={() => void companies.refetch()}>
                Try again
              </button>
            </p>
          ) : (
            <OptionFinder
              label="Find a company"
              options={(companies.data ?? []).map((c) => ({ value: c.slug, label: c.name }))}
              first={[]}
              chosen={params.company}
              toggle={(value) => change((old) => ({ company: toggled(old.company, value) }))}
              nothing={companies.isPending ? 'Loading companies…' : "We don't follow this company."}
            />
          )}
        </Group>
      </div>
    </details>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Check(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The id of a text that explains it. */
  note?: string;
  children: ReactNode;
}) {
  return (
    // Taller on phones, where fingers do the clicking.
    <label className="-mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1 text-[15px] leading-snug has-checked:bg-soft wide:min-h-9">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
        aria-describedby={props.note}
        className="size-4.5 flex-none accent-ink"
      />
      {props.children}
    </label>
  );
}

const MOST_MATCHES = 8;

/** Lower case without accents or punctuation, so "montreal" finds "Montréal". */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Checkboxes for a list too long to show: a few to begin with, the rest by typing. */
function OptionFinder(props: {
  label: string;
  options: Option[];
  /** Values to show before anything is typed. */
  first: string[];
  chosen: string[] | undefined;
  toggle: (value: string) => void;
  nothing: string;
}) {
  const { options, chosen = [] } = props;
  const [text, setText] = useState('');
  // Whatever was chosen stays in view, so that unticking it doesn't take it away.
  const [shown, setShown] = useState([...props.first, ...chosen]);
  const added = chosen.filter((value) => !shown.includes(value));
  if (added.length) setShown([...shown, ...added]);

  const words = plain(text);
  const found = options.filter(({ value, label }) =>
    words
      ? ` ${plain(label)}`.includes(` ${words}`) || value.toLowerCase() === words
      : shown.includes(value),
  );
  const listed = words ? found.slice(0, MOST_MATCHES) : found;

  return (
    <>
      <input
        type="text"
        aria-label={props.label}
        placeholder={props.label}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={`${field} my-1 text-base placeholder:text-muted wide:text-[15px]`}
      />
      {listed.map(({ value, label }) => (
        <Check key={value} checked={chosen.includes(value)} onChange={() => props.toggle(value)}>
          {label}
        </Check>
      ))}
      <p role="status" className="text-sm text-muted">
        {words && found.length === 0 && props.nothing}
        {found.length > listed.length &&
          `${found.length - listed.length} more. Keep typing to narrow them down.`}
      </p>
    </>
  );
}

interface Chip {
  key: string;
  label: string;
  remove: (old: SearchParams) => SearchParams;
}

function chipsFor(params: SearchParams, companyName: (slug: string) => string): Chip[] {
  const chips: Chip[] = [];
  const add = (key: string, label: string, remove: Chip['remove']) =>
    chips.push({ key, label, remove });

  for (const value of params.where ?? []) {
    const label = PLACES.find((place) => place.value === value)?.label ?? value;
    add(`where ${value}`, label, (old) => ({ where: without(old.where, value) }));
  }
  for (const value of params.workplace ?? []) {
    const label = value === 'unknown' ? 'Workplace not stated' : WORKPLACE_LABELS[value];
    add(`workplace ${value}`, label, (old) => ({ workplace: without(old.workplace, value) }));
  }
  if (params.pay) add('pay', payFloorText(params.pay), () => ({ pay: undefined }));
  if (params.nopay) add('nopay', 'Only roles that post pay', () => ({ nopay: undefined }));
  if (params.posted) {
    const label = `Posted in the ${POSTED_WITHIN[params.posted]?.toLowerCase()}`;
    add('posted', label, () => ({ posted: undefined }));
  }
  if (params.ghosts) add('ghosts', 'Ghost jobs hidden', () => ({ ghosts: undefined }));
  for (const value of params.level ?? []) {
    add(`level ${value}`, LEVEL_LABELS[value], (old) => ({ level: without(old.level, value) }));
  }
  for (const value of params.type ?? []) {
    add(`type ${value}`, FAMILY_LABELS[value], (old) => ({ type: without(old.type, value) }));
  }
  for (const value of params.company ?? []) {
    const label = companyName(value);
    add(`company ${value}`, label, (old) => ({ company: without(old.company, value) }));
  }
  return chips;
}

/** Every filter in use, each with a way out. */
export function Chips({ params, change }: FilterProps) {
  const companies = useCompanies(params.company !== undefined);
  const chips = chipsFor(
    params,
    (slug) => companies.data?.find((company) => company.slug === slug)?.name ?? slug,
  );
  if (chips.length === 0) return null;
  return (
    <>
      <ul aria-label="Filters in use" className="contents">
        {chips.map((chip) => (
          <li key={chip.key} className="max-w-full">
            <button
              type="button"
              onClick={() => change(chip.remove)}
              className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-control border border-line bg-soft px-3 text-left text-sm font-medium wide:min-h-9"
            >
              <span>
                <span className="sr-only">Remove</span> {chip.label}
              </span>
              <Icon name="close" className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => change(NO_FILTERS)}
        className={`${textButton} px-1 text-sm wide:min-h-9`}
      >
        Clear all
      </button>
    </>
  );
}

/** The filters on a phone: a screen of their own over the results. */
export function FilterScreen(
  props: FilterProps & {
    /** The slider's place, and what moves it. */
    floor: number | undefined;
    setFloor: (floor: number | undefined) => void;
    onClose: () => void;
    /** "Show 24 roles" */
    showText: string;
  },
) {
  const { params, change, onClose } = props;
  const title = useId();
  const payNote = useId();
  return (
    <Screen labelledBy={title} onClose={onClose}>
      <div className="flex flex-none items-center gap-2 border-b border-line py-2 pr-2 pl-4">
        <h2 id={title} className="text-xl font-semibold tracking-tight">
          Filters
        </h2>
        <button
          type="button"
          onClick={() => change(NO_FILTERS)}
          className={`${textButton} ml-auto px-2 text-[15px]`}
        >
          Clear all
        </button>
        <button
          type="button"
          aria-label="Close filters"
          onClick={onClose}
          className="inline-flex size-11 cursor-pointer items-center justify-center rounded-control"
        >
          <Icon name="close" className="size-5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6">
        <div className="mx-auto flex max-w-2xl flex-col gap-8">
          <Group title="Sort">
            <SortSelect params={params} change={change} className="mt-1 block text-base" />
          </Group>
          <Group title="Pay">
            <p aria-hidden="true" className="text-xl font-semibold tracking-tight">
              {floorText(props.floor)}
            </p>
            {/* Room for the ends of the slider, and for a thumb at either end. */}
            <div className="px-3 pt-1 pb-2">
              <PaySlider value={props.floor} onChange={props.setFloor} note={payNote} />
              <PayAxis />
            </div>
            <p id={payNote} className="text-sm text-muted">
              {PAY_NOTE}
            </p>
            <UnknownPay params={params} change={change} />
          </Group>
          <WorkplaceFilter params={params} change={change} />
          <FilterFields params={params} change={change} />
        </div>
      </div>
      <div className="flex flex-none justify-center border-t border-line px-4 py-3">
        <button type="button" className={`${primaryButton} w-full max-w-2xl`} onClick={onClose}>
          {props.showText}
        </button>
      </div>
    </Screen>
  );
}
