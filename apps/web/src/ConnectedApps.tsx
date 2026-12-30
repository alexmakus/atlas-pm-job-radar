import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { disconnectApp, listApps, serverAddress } from './apps.js';
import type { AuthClient } from './auth.js';
import { withDate } from './format.js';
import { CopyButton, ErrorMessage, secondaryButton } from './ui.js';

/** The part of the account page about AI apps. Absent while Supabase has them switched off. */
export function ConnectedApps({ auth }: { auth: AuthClient }) {
  const queries = useQueryClient();
  const apps = useQuery({
    queryKey: ['connected-apps'],
    queryFn: () => listApps(auth),
    // An app is connected elsewhere, often just before the member looks here.
    staleTime: 0,
  });
  const disconnect = useMutation({
    mutationFn: (id: string) => disconnectApp(auth, id),
    onSettled: () => queries.invalidateQueries({ queryKey: ['connected-apps'] }),
  });
  if (apps.isPending || apps.data === null) return null;

  return (
    <section className="flex w-full flex-col items-start gap-3 border-t border-line pt-6">
      <h2 className="text-lg font-semibold tracking-tight">Connect your AI</h2>
      <p className="max-w-prose">
        Let an AI app such as Claude or ChatGPT search roles for you. In the app, add a custom
        connector (also called an MCP server) with this address, then sign in here when it asks.
      </p>
      <div className="flex w-full flex-wrap items-center gap-3">
        <code className="min-w-0 rounded-control border border-line px-3 py-2.5 text-[15px] break-all">
          {serverAddress()}
        </code>
        <CopyButton
          text={serverAddress}
          label="Copy address"
          copied="Address copied"
          failed="Select the address and copy it instead."
        />
      </div>
      <p className="max-w-prose text-muted">
        A connected app can search and read, and can't change anything. What you ask it is handled
        under that app's own privacy terms.
      </p>
      {apps.data && apps.data.length > 0 && (
        <ul aria-label="Connected apps" className="w-full">
          {apps.data.map(({ id, name, since }) => (
            <li
              key={id}
              className="flex items-center justify-between gap-3 border-t border-line py-3"
            >
              <span className="min-w-0">
                <span className="block font-semibold break-words">{name}</span>
                <span className="text-sm text-muted">Connected {withDate(since)}</span>
              </span>
              <button
                type="button"
                aria-label={`Disconnect ${name}`}
                disabled={disconnect.isPending}
                className={`${secondaryButton} flex-none`}
                onClick={() => disconnect.mutate(id)}
              >
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorMessage>
        {disconnect.isError
          ? "We couldn't disconnect the app. Check your connection and try again."
          : apps.isError && "We couldn't load your connected apps. Reload the page to try again."}
      </ErrorMessage>
    </section>
  );
}
