import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { useT } from '../i18n';

/** What the launch scan covers, said plainly before and while it runs. */
export function LaunchScope() {
  const { launch, settings } = useStore();
  const dp = useDisplayPath();
  const t = useT();
  if (!launch) return null;
  const roots = launch.roots.map((r) => dp(r));
  return (
    <p className="muted text-xs" data-testid="launch-scope">
      {launch.state === 'disabled' ? t('launch.off') : t('launch.auto')}{' '}
      {roots.length
        ? t('launch.projectFolders', { list: roots.join(t('common.listSep')) })
        : t('launch.noProjectFolders')}
      {t('launch.plusCaches')}{' '}
      {launch.personalScannersIncluded
        ? `${t('launch.excludedPlain')} ${t('launch.mediaIncluded')} ${
            launch.mediaRoots?.length
              ? t('launch.mediaFolders', {
                  list: launch.mediaRoots.map((r) => dp(r)).join(t('common.listSep')),
                })
              : ''
          }`
        : settings?.exclusions.length
          ? t('launch.excludedCount', { count: settings.exclusions.length })
          : t('launch.excluded')}{' '}
      {t('launch.readOnly')}{' '}
      <a href="#/settings" className="underline">
        {t('launch.change')}
      </a>
    </p>
  );
}
