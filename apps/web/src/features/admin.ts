import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type {
  Factory,
  MyWork,
  DeclarationRegisterRow,
  DocumentRow,
  FollowUpRow,
  MarketPrices,
  MilestoneRule,
  Paginated,
  PublicHoliday,
  QuotationDetail,
  QuotationRow,
  QuotationRate,
  QuotationService,
  QuotationTemplate,
  RoleInfo,
  SettingsBundle,
  StaffMember,
} from '@gs/shared';
import { api } from '../lib/api';
import { queryKeys } from '../lib/queryKeys';

type Query = Record<string, string | number | boolean | undefined>;

/** Mutation that refreshes the given query prefixes afterwards. */
export function useApiMutation<V, R = unknown>(fn: (v: V) => Promise<R>, invalidate: QueryKey[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k }))),
  });
}

export const useStaff = () =>
  useQuery({ queryKey: ['staff'], queryFn: () => api<StaffMember[]>('/staff') });
export const useRoles = () =>
  useQuery({ queryKey: ['staff', 'roles'], queryFn: () => api<RoleInfo[]>('/staff/roles') });
export const useSettings = () =>
  useQuery({ queryKey: ['settings'], queryFn: () => api<SettingsBundle>('/settings') });
/** Settings → Rates (fuel and metal boxes). Refetched every 5 minutes so the hourly metal prices show up. */
export const useMarketPrices = () =>
  useQuery({
    queryKey: ['settings', 'market'],
    queryFn: () => api<MarketPrices>('/settings/market-prices'),
    refetchInterval: 5 * 60_000,
  });

/** Settings → Public holidays: one year's Cambodian public holidays, by date. */
export const usePublicHolidays = (year: number) =>
  useQuery({
    queryKey: ['settings', 'holidays', year],
    queryFn: () => api<PublicHoliday[]>('/settings/public-holidays', { query: { year } }),
  });

export const useMilestoneRules = () =>
  useQuery({
    queryKey: ['settings', 'milestone-rules'],
    queryFn: () => api<MilestoneRule[]>('/settings/milestone-rules'),
  });

/** My Work: live shipping-plan jobs with their current stage, alerts and clients. */
export const useMyWork = () =>
  useQuery({
    queryKey: ['follow-ups', 'my-work'],
    queryFn: () => api<MyWork>('/follow-ups/my-work'),
    refetchInterval: 5 * 60_000,
  });

export const useFollowUps = (q: Query) =>
  useQuery({
    queryKey: ['follow-ups', q],
    queryFn: () => api<Paginated<FollowUpRow>>('/follow-ups', { query: q }),
    placeholderData: keepPreviousData,
  });

export const useDocuments = (q: Query, enabled = true) =>
  useQuery({
    queryKey: ['documents', q],
    queryFn: () => api<Paginated<DocumentRow>>('/documents', { query: q }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useDeclarationRegister = (q: Query) =>
  useQuery({
    queryKey: ['operations', q],
    queryFn: () => api<Paginated<DeclarationRegisterRow>>('/operations/declarations', { query: q }),
    placeholderData: keepPreviousData,
  });

export const useQuotationTemplates = () =>
  useQuery({
    queryKey: ['quotations', 'templates'],
    queryFn: () => api<QuotationTemplate[]>('/quotations/templates'),
    staleTime: Infinity,
  });
/** The service catalog shared by every port (Quotations → Manage services). */
export const useQuotationServices = () =>
  useQuery({
    queryKey: ['quotations', 'services'],
    queryFn: () => api<QuotationService[]>('/quotations/services'),
  });
/** Factories goods are trucked to / from (Setup › Factories), for factory trucking prices. */
export const useFactories = () =>
  useQuery({
    queryKey: ['quotations', 'factories'],
    queryFn: () => api<Factory[]>('/quotations/factories'),
  });
/** Setup › Rates: one port's prices (every port without a key). */
export const useQuotationRates = (templateKey?: string) =>
  useQuery({
    queryKey: ['quotations', 'rates', templateKey ?? 'all'],
    queryFn: () =>
      api<QuotationRate[]>('/quotations/rates', { query: templateKey ? { templateKey } : {} }),
  });
export const useQuotations = (q: Query) =>
  useQuery({
    queryKey: ['quotations', 'list', q],
    queryFn: () => api<Paginated<QuotationRow>>('/quotations', { query: q }),
    placeholderData: keepPreviousData,
  });
export const useQuotation = (id: string | undefined) =>
  useQuery({
    queryKey: ['quotations', 'detail', id],
    queryFn: () => api<QuotationDetail>(`/quotations/${id}`),
    enabled: !!id,
  });

export const ADMIN_KEYS = { lookups: queryKeys.lookups, nav: queryKeys.navCounts };
