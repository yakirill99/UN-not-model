/** The build version pinned to the top-right corner next to the theme switch.
 *
 * Every rebuild is traceable: scripts/prod-up.sh bakes the git version
 * (`v0.5.0-38-g77687c1`) at image build time, a plain `pnpm dev` shows `dev`.
 * Narrow screens show the short form (up to the build number); the full string
 * with the commit id is always in the tooltip.
 */
export function BuildVersion({
  value = import.meta.env.VITE_APP_VERSION || 'dev',
}: {
  value?: string
}) {
  const short = value.split('-').slice(0, 2).join('-')
  return (
    <span className="build-version" title={`Сборка ${value}`}>
      <span className="bv-full">{value}</span>
      <span className="bv-short">{short}</span>
    </span>
  )
}
