import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { hasGlobalCompanyAccess, hasUserPermission, reportNumberSchema } from '@weldcosta/shared';
import { Icon } from '../../components/icon';
import { api, apiUrl } from '../../services/api';
import { offlineScope } from '../../services/offline-cache';
import { offlineDisk } from '../../services/offline-disk';
import { useAuth } from '../../stores/auth';
import { useConnectivity } from '../../stores/connectivity';
import { useTheme } from '../../utils/theme';
import { useOfflineReports } from './offline-report-store';

type CachedReportNumber = {
  id: string;
  number: string;
  projectId: string;
  createdById: string;
  clientDraftId?: string | null;
  deletedAt?: string | null;
};

export function ReportNumberWarning({
  number,
  companyId,
  projectId,
  reportId,
  localId,
}: {
  number: string;
  companyId: string;
  projectId: string;
  reportId?: string;
  localId: string;
}) {
  const { tokens, styles } = useTheme();
  const user = useAuth((state) => state.session?.user);
  const online = useConnectivity((state) => state.online);
  const parsed = reportNumberSchema.safeParse(number);
  const entered = parsed.data ?? '';
  const comparable = entered.toLowerCase();
  const localDuplicate = useOfflineReports((state) =>
    Object.values(state.drafts).some(
      (draft) =>
        draft.userId === user?.id &&
        draft.projectId === projectId &&
        draft.id !== localId &&
        (!reportId || draft.baseReport?.id !== reportId) &&
        draft.values.number?.trim().toLowerCase() === comparable,
    ),
  );
  const enabled = !!(
    entered &&
    projectId &&
    user &&
    hasUserPermission(user, 'reports.view') &&
    (hasGlobalCompanyAccess(user.role.code) || user.companyIds?.includes(companyId))
  );
  const userId = user?.id;
  const onlyOwn = user?.role.code === 'OPERATOR';
  const params = new URLSearchParams({ projectId, number: entered, clientDraftId: localId });
  if (reportId) params.set('reportId', reportId);
  const url = '/reports/number-exists?' + params.toString();
  const lookup = JSON.stringify([userId, onlyOwn, online, url]);
  const [duplicateLookup, setDuplicateLookup] = useState<string>();

  useEffect(() => {
    setDuplicateLookup(undefined);
    if (!enabled || !userId || localDuplicate) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const exists = online
          ? (await api<{ exists: boolean }>(url, { accountId: userId, signal: controller.signal }))
              .exists
          : Object.values(
              (await offlineDisk.get<Record<string, CachedReportNumber>>(
                offlineScope(apiUrl, userId),
                'catalog-reports',
              )) ?? {},
            ).some(
              (report) =>
                report.projectId === projectId &&
                report.id !== reportId &&
                !report.deletedAt &&
                (!onlyOwn || report.createdById === userId) &&
                !(report.createdById === userId && report.clientDraftId === localId) &&
                report.number?.trim().toLowerCase() === comparable,
            );
        if (exists && !controller.signal.aborted) setDuplicateLookup(lookup);
      } catch {
        // Advisory only. A failed lookup never becomes a form or save error.
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    enabled,
    userId,
    localDuplicate,
    online,
    url,
    projectId,
    reportId,
    onlyOwn,
    localId,
    comparable,
    lookup,
  ]);

  if (!enabled || (!localDuplicate && duplicateLookup !== lookup)) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 5, gap: 6 }}>
      <Icon name="alert" size={14} color={tokens.colors.amber} />
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.muted, { flex: 1, fontSize: 12, color: tokens.colors.amber }]}
      >
        Já existe outro relatório com esse número nesta obra. Você pode continuar.
      </Text>
    </View>
  );
}
