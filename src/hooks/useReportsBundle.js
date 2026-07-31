import { useMemo } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { isApiMode } from '../services/apiMode'
import * as crmApi from '../services/crmApi'
import {
  arAgingBuckets,
  cycleTimeStats,
  deriveSalesFilteredEntities,
  executiveKpis,
  enquiriesByField,
  formatRangeSubtitle,
  getRangeFromPreset,
  getSalesTeamUsers,
  invoicesByPaymentMethod,
  invoicesByPaymentStatus,
  monthlyBilledVsPaid,
  monthlyTrend,
  overdueInvoicesSummary,
  pipelineFunnelCounts,
  pricingUserWorkload,
  quoteOutcomeTable,
  quotationsByStatus,
  rangeFromInputs,
  salesTeamLeaderboard,
  topClientsByPaidRevenue,
  topFieldCounts,
} from '../utils/reporting'

const EMPTY_KPIS = {
  newClients: 0,
  enquiries: 0,
  quotations: 0,
  invoices: 0,
  pipelineValue: 0,
  quotedValue: 0,
  wonQuoteValue: 0,
  billed: 0,
  collected: 0,
  outstanding: 0,
  quotedEnquiries: 0,
  conversionRate: 0,
}

/** Normalize server KPI payload (camelCase; tolerate legacy snake_case). */
export function normalizeReportsKpis(raw) {
  if (!raw) return { ...EMPTY_KPIS }
  const n = (v) => (v == null || Number.isNaN(Number(v)) ? 0 : Number(v))
  return {
    newClients: n(raw.newClients ?? raw.new_clients),
    enquiries: n(raw.enquiries),
    quotations: n(raw.quotations),
    invoices: n(raw.invoices),
    pipelineValue: n(raw.pipelineValue ?? raw.pipeline_value),
    quotedValue: n(raw.quotedValue ?? raw.quoted_value),
    wonQuoteValue: n(raw.wonQuoteValue ?? raw.won_quote_value),
    billed: n(raw.billed),
    collected: n(raw.collected),
    outstanding: n(raw.outstanding),
    quotedEnquiries: n(raw.quotedEnquiries ?? raw.quoted_enquiries),
    conversionRate: n(raw.conversionRate ?? raw.conversion_rate),
  }
}

/**
 * Reports data: server bundle in API mode, local Zustand compute otherwise.
 */
export function useReportsBundle({
  clients,
  enquiries,
  quotations,
  invoices,
  users,
  preset,
  rangeMode,
  fromStr,
  toStr,
  salesUserFilter,
}) {
  const range = useMemo(() => {
    if (rangeMode === 'custom') return rangeFromInputs(fromStr, toStr)
    return getRangeFromPreset(preset)
  }, [rangeMode, preset, fromStr, toStr])

  const salesTeamUsers = useMemo(() => getSalesTeamUsers(users), [users])

  const apiParams = useMemo(
    () => ({
      preset: rangeMode === 'custom' ? undefined : preset,
      from: rangeMode === 'custom' && fromStr ? fromStr : undefined,
      to: rangeMode === 'custom' && toStr ? toStr : undefined,
      salesUserId: salesUserFilter || undefined,
    }),
    [rangeMode, preset, fromStr, toStr, salesUserFilter],
  )

  const { data: api, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['reports', apiParams],
    queryFn: () => crmApi.apiGetReportsBundle(apiParams),
    enabled: isApiMode(),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })

  const local = useMemo(() => {
    const { ce, cq, ci, cc } = deriveSalesFilteredEntities(
      clients,
      enquiries,
      quotations,
      invoices,
      range,
      salesUserFilter || null,
      salesTeamUsers,
    )
    const invoicesForAr = salesUserFilter
      ? invoices.filter(() => true)
      : invoices
    return {
      ce,
      cq,
      ci,
      cc,
      kpis: executiveKpis({
        clients,
        enquiries,
        quotations,
        invoices,
        range,
        salesUserId: salesUserFilter || undefined,
        salesTeamUsers,
      }),
      salesLeaderboard: salesTeamLeaderboard(
        clients,
        enquiries,
        quotations,
        invoices,
        range,
        salesTeamUsers,
      ),
      byService: enquiriesByField(ce, 'serviceType'),
      byTemplate: enquiriesByField(ce, 'enquiryTemplate'),
      byStatus: enquiriesByField(ce, 'status'),
      quoteStatus: quotationsByStatus(cq),
      invPay: invoicesByPaymentStatus(ci),
      trend: monthlyTrend(ce, cq, ci, range),
      topClients: topClientsByPaidRevenue(ci, clients, 15),
      overdue: overdueInvoicesSummary(ci),
      aging: arAgingBuckets(ci),
      funnel: pipelineFunnelCounts(ce, cq, ci),
      quoteOutcomes: quoteOutcomeTable(cq),
      cycleStats: cycleTimeStats(ce, cq, ci),
      pricingLoad: pricingUserWorkload(ce).map((r) => {
        const u = users.find((x) => x.id === r.userId)
        return { ...r, name: u?.name || r.userId, email: u?.email || '', role: u?.role || '' }
      }),
      topOrigins: topFieldCounts(ce, 'originCountry', 14),
      topDests: topFieldCounts(ce, 'destCountry', 14),
      byShipment: enquiriesByField(ce, 'shipmentType'),
      bySalesChannel: enquiriesByField(ce, 'salesChannel'),
      byCustomerType: enquiriesByField(ce, 'customerType'),
      billedVsPaidTrend: monthlyBilledVsPaid(ci, range),
      invoicesByMethod: invoicesByPaymentMethod(ci),
    }
  }, [
    clients,
    enquiries,
    quotations,
    invoices,
    users,
    range,
    salesUserFilter,
    salesTeamUsers,
  ])

  const fromApi = isApiMode() && api

  return {
    range,
    rangeSubtitle: formatRangeSubtitle(range),
    loading: isApiMode() && isLoading && !api,
    refetching: isApiMode() && isFetching && Boolean(api),
    reportsError: isApiMode() && isError ? error : null,
    refetch,
    ce: fromApi ? [] : local.ce,
    cq: fromApi ? [] : local.cq,
    ci: fromApi ? [] : local.ci,
    kpis: fromApi ? normalizeReportsKpis(api.kpis) : local.kpis,
    salesLeaderboard: fromApi
      ? (api.salesLeaderboard || []).map((r) => ({
          ...r,
          quotations: r.quotations ?? 0,
          invoices: r.invoices ?? 0,
          clientsInPeriod: r.clientsInPeriod ?? 0,
          distinctClientsWithEnquiries: r.distinctClientsWithEnquiries ?? 0,
          quotedValue: r.quotedValue ?? 0,
          wonQuoteValue: r.wonQuoteValue ?? 0,
          conversionRate: r.conversionRate ?? 0,
        }))
      : local.salesLeaderboard,
    byService: fromApi ? api.byService || [] : local.byService,
    byTemplate: fromApi ? api.byTemplate || [] : local.byTemplate,
    byStatus: fromApi ? api.byStatus || [] : local.byStatus,
    quoteStatus: fromApi ? api.quoteStatus || [] : local.quoteStatus,
    invPay: fromApi ? api.invPay || [] : local.invPay,
    trend: fromApi ? api.trend || [] : local.trend,
    topClients: fromApi ? api.topClients || [] : local.topClients,
    overdue: fromApi
      ? api.overdue || { overdueCount: 0, overdueAmount: 0, openCount: 0 }
      : local.overdue,
    aging: fromApi ? api.aging || [] : local.aging,
    funnel: fromApi
      ? api.funnel || {
          enquiries: 0,
          enquiriesWithQuote: 0,
          quotations: 0,
          quotationsAccepted: 0,
          quotationsRejected: 0,
          invoices: 0,
        }
      : local.funnel,
    quoteOutcomes: fromApi ? api.quoteOutcomes || [] : local.quoteOutcomes,
    cycleStats: fromApi ? local.cycleStats : local.cycleStats,
    pricingLoad: fromApi
      ? (api.pricingLoad || []).map((r) => {
          const u = users.find((x) => x.id === r.userId)
          return { ...r, name: u?.name || r.userId, email: u?.email || '', role: u?.role || '' }
        })
      : local.pricingLoad,
    topOrigins: fromApi ? api.topOrigins || [] : local.topOrigins,
    topDests: fromApi ? api.topDests || [] : local.topDests,
    byShipment: fromApi ? api.byShipment || [] : local.byShipment,
    bySalesChannel: fromApi ? api.bySalesChannel || [] : local.bySalesChannel,
    byCustomerType: fromApi ? api.byCustomerType || [] : local.byCustomerType,
    billedVsPaidTrend: fromApi ? local.billedVsPaidTrend : local.billedVsPaidTrend,
    invoicesByMethod: fromApi ? local.invoicesByMethod : local.invoicesByMethod,
    useServerReports: Boolean(fromApi),
  }
}
