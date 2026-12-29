import { useQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { CrawlRun, CrawlStatus, ProblemBoard } from './api.js';
import { durationText, momentText, sinceText, withDate } from './format.js';
import { isLate } from './late.js';
import { Message, NotFound, Page, primaryButton } from './ui.js';

const route = getRouteApi('/admin');

/** The nightly job is stopped after three and a half hours. */
const STOPPED_AFTER = 4 * 60 * 60 * 1000;

const SYSTEMS: Record<string, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workday: 'Workday',
  oracle: 'Oracle',
  smartrecruiters: 'SmartRecruiters',
  icims: 'iCIMS',
  successfactors: 'SuccessFactors',
  eightfold: 'Eightfold',
  phenom: 'Phenom',
  radancy: 'Radancy',
  bamboohr: 'BambooHR',
  jobvite: 'Jobvite',
  rippling: 'Rippling',
};

const systemName = (platform: string) => SYSTEMS[platform] ?? platform.replace(/^custom:/, '');
const n = (count: number) => count.toLocaleString('en-US');

/** Crawl health (WEB-19). The database refuses anyone but an admin; they see "Page not found". */
export function AdminPage() {
  const { api } = route.useRouteContext();
  const { data, isPending, refetch } = useQuery({
    queryKey: ['crawl-status'],
    queryFn: ({ signal }) => api.crawlStatus(signal),
    // An admin who comes back to this page wants to know how things are now.
    staleTime: 0,
  });

  if (data === null) return <NotFound />;
  return (
    <Page title="Crawl status">
      {data ? (
        <Status status={data} />
      ) : isPending ? (
        <p role="status" className="text-muted">
          Loading…
        </p>
      ) : (
        <div className="-mx-6 -my-12">
          <Message
            title="We couldn't load the crawl status"
            action={
              <button type="button" className={primaryButton} onClick={() => void refetch()}>
                Try again
              </button>
            }
          >
            Check your connection and try again.
          </Message>
        </div>
      )}
    </Page>
  );
}

function Status({ status }: { status: CrawlStatus }) {
  const { runs, last_crawl_at } = status;
  const [newest] = runs;
  const last = runs.find((run) => run.finished_at !== null);
  if (!newest) return <p>There hasn't been a nightly check yet.</p>;

  return (
    <>
      {last_crawl_at !== null && isLate(last_crawl_at) && (
        <p role="status" className="rounded-[10px] bg-warn-soft px-4 py-3 text-warn">
          The nightly check is late. Roles were last updated {sinceText(last_crawl_at)}.
        </p>
      )}
      <Section title="Last run">
        {newest.finished_at === null && (
          <p>
            {isStopped(newest)
              ? `The check that started ${inSentence(newest.started_at)} didn't finish.`
              : `A check is running now. It started ${inSentence(newest.started_at)}.`}
          </p>
        )}
        {last ? (
          <LastRun run={last} platforms={status.platforms} />
        ) : (
          <p>No check has finished yet.</p>
        )}
      </Section>
      <Section title="Boards that need attention">
        <Problems boards={status.attention} total={status.attention_total} />
      </Section>
      <Section title="Recent nights">
        <Nights runs={runs} />
      </Section>
    </>
  );
}

const isStopped = (run: CrawlRun) => Date.now() - Date.parse(run.started_at) > STOPPED_AFTER;

/** "Today at 3:34 PM" in the middle of a sentence. Months keep their capital. */
const inSentence = (iso: string) =>
  momentText(iso).replace(/^(Today|Yesterday)/, (word) => word.toLowerCase());

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex w-full flex-col gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

const box = 'rounded-2xl border border-line bg-card';

function LastRun({ run, platforms }: { run: CrawlRun; platforms: CrawlStatus['platforms'] }) {
  const facts: Array<[string, ReactNode]> = [
    ['Boards read', `${n(run.boards_read)} of ${n(run.boards_total)}`],
    ['Failed', n(run.boards_failed)],
    ['Not reached', n(run.boards_skipped)],
    ['Roles added', n(run.roles_opened)],
    ['Roles closed', n(run.roles_closed)],
  ];
  return (
    <>
      <p>
        Finished {inSentence(run.finished_at ?? run.started_at)}
        {run.finished_at !== null &&
          `, after ${durationText(Date.parse(run.finished_at) - Date.parse(run.started_at))}`}
        .
      </p>
      {run.status === 'failed' && (
        <p className="rounded-[10px] bg-warn-soft px-4 py-3 text-warn">
          This run had a problem: too many boards failed, or some results couldn't be saved. No role
          is closed because of a failed board.
        </p>
      )}
      <dl className={`${box} flex flex-wrap gap-x-8 gap-y-4 px-5 py-4`}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="text-xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {run.boards_partly_read > 0 && (
        <p className="text-sm text-muted">
          {run.boards_partly_read === 1
            ? '1 of the boards was read only in part, so none of its roles were closed.'
            : `${n(run.boards_partly_read)} of the boards were read only in part, so none of their roles were closed.`}
        </p>
      )}
      {platforms.length > 0 && (
        <Table
          caption="Last run by job system"
          columns={['Job system', 'Read', 'Failed', 'Not reached']}
          rows={platforms.map((p) => ({
            key: p.platform,
            cells: [
              systemName(p.platform),
              n(p.boards_read),
              n(p.boards_failed),
              n(p.boards_skipped),
            ],
          }))}
        />
      )}
    </>
  );
}

function Problems({ boards, total }: { boards: ProblemBoard[]; total: number }) {
  if (boards.length === 0) return <p>None. Every board could be read recently.</p>;
  return (
    <>
      <p className="max-w-prose">
        We couldn't read these job boards. Their roles stay listed until a board can be read again.
        If one keeps failing, the company may have moved to another job system.
      </p>
      <ul className={box}>
        {boards.map((board) => (
          <li
            key={board.board_id}
            className="flex flex-col gap-0.5 border-b border-line px-5 py-3.5 last:border-b-0"
          >
            <p className="font-semibold">{board.company}</p>
            <p className="text-[15px]">{problemText(board)}</p>
            {/* Can quote the job site, so it must stay plain text. */}
            <p className="text-sm break-words text-muted">
              {systemName(board.platform)}, {board.token}
              {board.error !== null && `: ${board.error}`}
            </p>
          </li>
        ))}
      </ul>
      {total > boards.length && (
        <p className="text-sm text-muted">
          Showing the first {n(boards.length)} of {n(total)}.
        </p>
      )}
    </>
  );
}

function problemText({ failures_in_a_row: failures, last_read_at }: ProblemBoard): string {
  const what =
    failures === 0
      ? 'Not reached in the last three runs'
      : failures === 1
        ? 'Failed once'
        : `Failed ${n(failures)} times in a row`;
  return `${what}. ${last_read_at === null ? 'Never read' : `Last read ${withDate(last_read_at)}`}.`;
}

function Nights({ runs }: { runs: CrawlRun[] }) {
  return (
    <Table
      caption="Recent nights"
      hideCaption
      columns={['Night', 'Read', 'Failed', 'Added', 'Closed']}
      rows={runs.map((run) => {
        const counts = [run.boards_read, run.boards_failed, run.roles_opened, run.roles_closed];
        const note =
          run.finished_at === null
            ? isStopped(run)
              ? "Didn't finish"
              : 'Running'
            : run.status === 'failed'
              ? 'Had a problem'
              : null;
        return {
          key: run.id,
          cells: [
            <>
              {withDate(run.started_at)}
              {note && (
                <span
                  className={`block text-[13px] font-semibold ${note === 'Running' ? 'text-muted' : 'text-warn'}`}
                >
                  {note}
                </span>
              )}
            </>,
            // Counts are only known once a run has finished.
            ...counts.map((count) => (run.finished_at === null ? '–' : n(count))),
          ],
        };
      })}
    />
  );
}

/** The first column names the row; the others are numbers. */
function Table(props: {
  caption: string;
  hideCaption?: boolean;
  columns: string[];
  rows: Array<{ key: string | number; cells: ReactNode[] }>;
}) {
  const cell =
    'px-2 py-2.5 text-right first:pl-4 first:text-left last:pr-4 sm:first:pl-5 sm:last:pr-5';
  return (
    <div className={box}>
      <table className="w-full text-[15px] tabular-nums">
        <caption
          className={
            props.hideCaption ? 'sr-only' : 'px-4 pt-3.5 pb-1 text-left font-semibold sm:px-5'
          }
        >
          {props.caption}
        </caption>
        <thead>
          <tr className="text-sm text-muted">
            {props.columns.map((name) => (
              <th key={name} scope="col" className={`${cell} font-normal`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map(({ key, cells: [name, ...values] }) => (
            <tr key={key} className="border-t border-line align-top">
              <th scope="row" className={`${cell} font-normal`}>
                {name}
              </th>
              {values.map((value, i) => (
                <td key={props.columns[i + 1]} className={cell}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
