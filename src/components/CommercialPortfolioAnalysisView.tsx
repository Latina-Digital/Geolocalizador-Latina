/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Módulo "Mis Clientes y Análisis Comercial" — Arquitectura Dinámica con Modales y Drawers:
 * - Vista Principal Limpia: Hero del Cliente Activo (o Consolidado General) + 4 KPIs interactivos
 *   + Barra de Accesos Rápidos (Historial 12M, Inteligencia Comercial, Facturas/Cobros, + Registrar Visita)
 *   + Resumen Ejecutivo Ligero.
 * - Drawer Lateral Izquierdo: Cartera de Clientes con búsqueda y filtros (Todos, Activos, Fuga, Cobro)
 *   y botón "Ver Todos los Clientes" / auto-cierre al seleccionar un cliente.
 * - Modal Amplio: Historial de Compras 12 Meses (Cuadro 1 completo con Subgrupo, Último Precio, PDF y CSV).
 * - Modal Interactivo con Pestañas: Inteligencia Comercial Latina & Induless
 *   (A) Dejó de Comprar / Alerta de Fuga y (B) Oportunidades Mismo Subgrupo.
 * - Modal Rápido: Facturas por Vencer y Seguimiento de Cobros sin salir de la ficha del cliente.
 */

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ALL_PRODUCT_SUBGROUPS,
  ClientAttentionStatus,
  ClientPortfolioRecord,
  CollectionFollowUpEntry,
  InactiveChurnProductAlert,
  ProductBrand,
  ProductOpportunityRecommendation,
  ProductSubgroup,
  ReceivableInvoiceRecord,
  RegisterInvoiceFollowUpParams,
  SubgroupSuggestedProduct,
  analyzeClientProductOpportunities,
  analyzeSubgroupAndChurnIntelligence,
  buildConsolidatedPortfolioVirtualClient,
  calculateReceivablesKpis,
  exportClientCommercialAnalysisPdf,
  exportClientPurchases12MCsv,
  rankAndFilterClientPurchases12M,
} from '../services/commercialIntelligenceEngine';
import {
  Lock,
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  PlusCircle,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  TrendingDown,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ModalShell, SlideOverDrawer } from './ui/OverlayPrimitives';
import { ReceivablesCollectionsView } from './ReceivablesCollectionsView';
import { useGeoLatinaSystem } from '../context/GeoLatinaSystemContext';
import { OFFICIAL_CLIENT_TYPES } from '../services/clientCatalogEngine';
import { CreateRealClientInput } from '../services/realtimeSyncEngine';

interface CommercialPortfolioAnalysisViewProps {
  clients: ClientPortfolioRecord[];
  selectedClientId: string;
  onSelectClient: (clientId: string) => void;
  committedOpportunities: Record<string, string>;
  onScheduleOpportunityCommitment: (
    client: ClientPortfolioRecord,
    opportunity: ProductOpportunityRecommendation
  ) => void;
  onNavigateToClientOnMap: (client: ClientPortfolioRecord) => void;
  invoices?: ReceivableInvoiceRecord[];
  currentUserName?: string;
  currentUserRole?: string;
  onRegisterInvoiceFollowUp?: (
    params: RegisterInvoiceFollowUpParams
  ) =>
    | {
        createdFollowUp: CollectionFollowUpEntry;
        targetInvoice: ReceivableInvoiceRecord | null;
      }
    | void;
  onUpdateClientPhone?: (clientId: string, newFormattedPhone: string) => void;
  onOpenRegisterVisitModal?: () => void;
  onCreateClient?: (
    input: Omit<
      CreateRealClientInput,
      'supervisorId' | 'supervisorName' | 'executiveId' | 'executiveName'
    >
  ) => ClientPortfolioRecord;
  externalOpenIntelligenceRequest?: {
    tab: 'INACTIVOS_FUGA' | 'EXPANSION_SUBGRUPO';
    token: number;
  } | null;
}

export const CommercialPortfolioAnalysisView: React.FC<CommercialPortfolioAnalysisViewProps> = ({
  clients,
  selectedClientId,
  onSelectClient,
  committedOpportunities,
  onScheduleOpportunityCommitment,
  onNavigateToClientOnMap,
  invoices = [],
  currentUserName = 'Ejecutivo Comercial',
  currentUserRole = 'EJECUTIVO_VENTAS',
  onRegisterInvoiceFollowUp,
  onUpdateClientPhone,
  onOpenRegisterVisitModal,
  onCreateClient,
  externalOpenIntelligenceRequest,
}) => {
  const { activePermissions } = useGeoLatinaSystem();

  // Estados de Drawers y Modales
  const [isPortfolioDrawerOpen, setIsPortfolioDrawerOpen] = useState(false);
  const [isHistory12MModalOpen, setIsHistory12MModalOpen] = useState(false);
  const [isIntelligenceModalOpen, setIsIntelligenceModalOpen] = useState(false);
  const [intelligenceTab, setIntelligenceTab] = useState<'INACTIVOS_FUGA' | 'EXPANSION_SUBGRUPO'>(
    'INACTIVOS_FUGA'
  );
  const [isInvoicesModalOpen, setIsInvoicesModalOpen] = useState(false);
  const [isCreateClientModalOpen, setIsCreateClientModalOpen] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newClientRazon, setNewClientRazon] = useState('');
  const [newClientRuc, setNewClientRuc] = useState('');
  const [newClientType, setNewClientType] = useState<string>(OFFICIAL_CLIENT_TYPES[0].label);
  const [newClientContact, setNewClientContact] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientCity, setNewClientCity] = useState('Guayaquil');
  const [newClientCreditUsd, setNewClientCreditUsd] = useState('');
  const [createClientError, setCreateClientError] = useState<string | null>(null);

  // Abrir directamente Inteligencia Comercial en la pestaña solicitada desde el Hub de Control Vital (solo una vez por token)
  const lastHandledIntelTokenRef = useRef<number>(0);
  useEffect(() => {
    if (
      externalOpenIntelligenceRequest &&
      externalOpenIntelligenceRequest.token !== lastHandledIntelTokenRef.current &&
      activePermissions.inteligenciaComercial
    ) {
      lastHandledIntelTokenRef.current = externalOpenIntelligenceRequest.token;
      setIntelligenceTab(externalOpenIntelligenceRequest.tab);
      setIsIntelligenceModalOpen(true);
    }
  }, [externalOpenIntelligenceRequest, activePermissions.inteligenciaComercial]);

  // Filtros del Drawer de Cartera de Clientes
  const [clientSearch, setClientSearch] = useState<string>('');
  const [attentionStatusFilter, setAttentionStatusFilter] = useState<'TODOS' | ClientAttentionStatus>(
    'TODOS'
  );

  // Controles de Ordenamiento, Marca y Subgrupo del CUADRO 1 (12 Meses)
  const [sortBy12M, setSortBy12M] = useState<'VALOR_DESC' | 'CANTIDAD_DESC'>('VALOR_DESC');
  const [brandFilter12M, setBrandFilter12M] = useState<'TODOS' | ProductBrand>('TODOS');
  const [subgrupoFilter12M, setSubgrupoFilter12M] = useState<'TODOS' | ProductSubgroup>('TODOS');

  // Filtros del Modal de Inteligencia Comercial (CUADRO 2)
  const [opportunityBrandFilter, setOpportunityBrandFilter] = useState<'TODOS' | ProductBrand>(
    'TODOS'
  );
  const [opportunitySubgrupoFilter, setOpportunitySubgrupoFilter] = useState<
    'TODOS' | ProductSubgroup
  >('TODOS');

  // Filtrado en tiempo real de la lista de clientes
  const visibleClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    return clients.filter((c) => {
      if (attentionStatusFilter !== 'TODOS' && c.estadoAtencion !== attentionStatusFilter) {
        return false;
      }
      if (q) {
        const hay = `${c.razonSocial} ${c.nombreComercial} ${c.ruc} ${c.codigoLatinaSoft} ${c.ciudad} ${c.sector} ${c.executiveName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, clientSearch, attentionStatusFilter]);

  // Cliente individual seleccionado o modo Consolidado General ("ALL")
  const selectedIndividualClient: ClientPortfolioRecord | null = useMemo(() => {
    if (!selectedClientId || selectedClientId === 'ALL') return null;
    return (
      visibleClients.find((c) => c.id === selectedClientId) ||
      clients.find((c) => c.id === selectedClientId) ||
      null
    );
  }, [selectedClientId, visibleClients, clients]);

  const isAllClientsConsolidatedMode = !selectedIndividualClient;

  // Registro activo: cliente individual o Consolidado General de Toda la Cartera
  const activeClient: ClientPortfolioRecord | null = useMemo(() => {
    if (selectedIndividualClient) return selectedIndividualClient;
    const baseList = visibleClients.length > 0 ? visibleClients : clients;
    if (baseList.length === 0) return null;
    return buildConsolidatedPortfolioVirtualClient(
      baseList,
      'Todos los Clientes de la Cartera Visible'
    );
  }, [selectedIndividualClient, visibleClients, clients]);

  // Facturas correspondientes al cliente activo (o a toda la cartera visible si está consolidado)
  const scopedClientInvoices = useMemo(() => {
    if (selectedIndividualClient) {
      return invoices.filter(
        (inv) =>
          inv.clientId === selectedIndividualClient.id ||
          inv.clientRuc === selectedIndividualClient.ruc
      );
    }
    return invoices;
  }, [invoices, selectedIndividualClient]);

  const clientReceivablesKpis = useMemo(
    () => calculateReceivablesKpis(scopedClientInvoices),
    [scopedClientInvoices]
  );

  // CUADRO 1: Historial de Compras de los Últimos 12 Meses
  const rankedPurchases12M = useMemo(() => {
    if (!activeClient) {
      return {
        items: [],
        totals: { totalQuantity: 0, totalSalesUsd: 0, latinaSalesUsd: 0, indulessSalesUsd: 0 },
      };
    }
    return rankAndFilterClientPurchases12M(
      activeClient.purchases12M,
      sortBy12M,
      brandFilter12M,
      subgrupoFilter12M
    );
  }, [activeClient, sortBy12M, brandFilter12M, subgrupoFilter12M]);

  // CUADRO 2: Inteligencia Comercial por Subgrupo y Productos Inactivos
  const subgroupIntelligence = useMemo(() => {
    if (!activeClient) {
      return {
        inactiveProducts: [],
        subgroupExpansions: [],
        totalValueAtRiskUsd: 0,
        totalSubgroupExpansionMonthlyUsd: 0,
      };
    }
    return analyzeSubgroupAndChurnIntelligence(activeClient, committedOpportunities);
  }, [activeClient, committedOpportunities]);

  const classicOpportunityAnalysis = useMemo(() => {
    if (!activeClient) {
      return {
        crossSell: [],
        reactivation: [],
        upSell: [],
        all: [],
        totalMonthlyPotentialUsd: 0,
      };
    }
    return analyzeClientProductOpportunities(activeClient, committedOpportunities);
  }, [activeClient, committedOpportunities]);

  const filteredInactiveProducts = useMemo(() => {
    return subgroupIntelligence.inactiveProducts.filter((item) => {
      if (opportunityBrandFilter !== 'TODOS' && item.brand !== opportunityBrandFilter) {
        return false;
      }
      if (opportunitySubgrupoFilter !== 'TODOS' && item.subgrupo !== opportunitySubgrupoFilter) {
        return false;
      }
      return true;
    });
  }, [subgroupIntelligence.inactiveProducts, opportunityBrandFilter, opportunitySubgrupoFilter]);

  const filteredSubgroupExpansions = useMemo(() => {
    return subgroupIntelligence.subgroupExpansions
      .filter((grp) =>
        opportunitySubgrupoFilter === 'TODOS' ? true : grp.subgrupo === opportunitySubgrupoFilter
      )
      .map((grp) => ({
        ...grp,
        suggestedSameSubgroupProducts: grp.suggestedSameSubgroupProducts.filter((prod) =>
          opportunityBrandFilter === 'TODOS' ? true : prod.brand === opportunityBrandFilter
        ),
      }))
      .filter((grp) => grp.suggestedSameSubgroupProducts.length > 0);
  }, [subgroupIntelligence.subgroupExpansions, opportunityBrandFilter, opportunitySubgrupoFilter]);

  const totalSuggestedSubgroupSkus = useMemo(
    () =>
      subgroupIntelligence.subgroupExpansions.reduce(
        (sum, grp) => sum + grp.suggestedSameSubgroupProducts.length,
        0
      ),
    [subgroupIntelligence.subgroupExpansions]
  );

  // Handlers de compromisos comerciales (preservan 100% la lógica)
  const handleCommitInactiveProduct = (item: InactiveChurnProductAlert) => {
    if (!activeClient) return;
    const rec: ProductOpportunityRecommendation = {
      id: item.id,
      clientId: activeClient.id,
      category: 'REACTIVATION',
      sku: item.sku,
      productName: item.productName,
      brand: item.brand,
      productLine: item.productLine,
      subgrupo: item.subgrupo,
      priority: 'ALTA',
      commercialPitch: `Reactivación prioritaria en Subgrupo "${item.subgrupo}": lleva ${item.daysWithoutPurchase} días sin facturar (Último precio: $${(Number(item.lastUnitPriceSoldUsd) || 0).toFixed(2)} el ${item.lastSaleFormattedDate || 'sin fecha'}). Solía comprar ${item.avgMonthlyQtySold ?? 0} ${item.unitLabel || 'u.'}/mes.`,
      suggestedGoalQty: item.avgMonthlyQtySold,
      unitLabel: item.unitLabel,
      estimatedMonthlyExtraUsd: item.valueAtRiskUsd,
      inactiveDays: item.daysWithoutPurchase,
      previousAvgMonthlyUsd: item.valueAtRiskUsd,
      referenceUnitPriceUsd: item.lastUnitPriceSoldUsd,
      committedInVisit: item.committedInVisit,
      committedAt: item.committedAt,
    };
    onScheduleOpportunityCommitment(activeClient, rec);
  };

  const handleCommitSubgroupSuggested = (prod: SubgroupSuggestedProduct) => {
    if (!activeClient) return;
    const rec: ProductOpportunityRecommendation = {
      id: prod.id,
      clientId: activeClient.id,
      category: 'CROSS_SELL',
      sku: prod.sku,
      productName: prod.productName,
      brand: prod.brand,
      productLine: prod.productLine,
      subgrupo: prod.subgrupo,
      priority: 'ALTA',
      commercialPitch: prod.commercialArgument,
      suggestedGoalQty: prod.suggestedGoalQty,
      unitLabel: prod.unitLabel,
      estimatedMonthlyExtraUsd: prod.estimatedMonthlyOpportunityUsd,
      referenceUnitPriceUsd: prod.referenceListPriceUsd,
      committedInVisit: prod.committedInVisit,
      committedAt: prod.committedAt,
    };
    onScheduleOpportunityCommitment(activeClient, rec);
  };

  const handleSelectClientFromDrawer = (clientId: string) => {
    if (selectedClientId === clientId) {
      onSelectClient('ALL');
    } else {
      onSelectClient(clientId);
    }
    setIsPortfolioDrawerOpen(false);
  };

  const openIntelligenceOnTab = (tab: 'INACTIVOS_FUGA' | 'EXPANSION_SUBGRUPO') => {
    setIntelligenceTab(tab);
    setIsIntelligenceModalOpen(true);
  };

  const handleOpenCreateClientModal = () => {
    setCreateClientError(null);
    setNewClientName('');
    setNewClientRazon('');
    setNewClientRuc('');
    setNewClientType(OFFICIAL_CLIENT_TYPES[0].label);
    setNewClientContact('');
    setNewClientPhone('');
    setNewClientAddress('');
    setNewClientCity('Guayaquil');
    setNewClientCreditUsd('');
    setIsCreateClientModalOpen(true);
  };

  const handleSubmitCreateClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateClient) return;
    const trimmedName = newClientName.trim();
    const trimmedRuc = newClientRuc.trim();
    const trimmedAddress = newClientAddress.trim();
    if (!trimmedName || !trimmedRuc || !trimmedAddress) {
      setCreateClientError('Complete nombre comercial, RUC/Cédula y dirección del cliente.');
      return;
    }
    const created = onCreateClient({
      nombreComercial: trimmedName,
      razonSocial: newClientRazon.trim() || trimmedName,
      ruc: trimmedRuc,
      tipoCliente: newClientType,
      contactoNombre: newClientContact.trim(),
      contactoTelefono: newClientPhone.trim(),
      direccion: trimmedAddress,
      ciudad: newClientCity.trim() || 'Guayaquil',
      cupoCreditoUsd: Number(newClientCreditUsd) || 0,
    });
    onSelectClient(created.id);
    setIsCreateClientModalOpen(false);
  };

  const createClientModalNode = (
    <ModalShell
      isOpen={isCreateClientModalOpen}
      onClose={() => setIsCreateClientModalOpen(false)}
      title="Registrar nuevo cliente"
      subtitle="Se guarda y sincroniza en tiempo real con todos los dispositivos conectados"
      icon={<Building2 className="w-5 h-5 text-amber-500" />}
      maxWidthClass="max-w-xl"
      testId="create-client-modal"
    >
      <form onSubmit={handleSubmitCreateClient} className="space-y-4">
        {createClientError && (
          <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
            {createClientError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nombre comercial *
            </label>
            <input
              type="text"
              required
              data-testid="new-client-name-input"
              value={newClientName}
              onChange={(e) => setNewClientName(e.target.value)}
              placeholder="Ej. Ferretería El Constructor"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              RUC / Cédula *
            </label>
            <input
              type="text"
              required
              data-testid="new-client-ruc-input"
              value={newClientRuc}
              onChange={(e) => setNewClientRuc(e.target.value)}
              placeholder="Ej. 0991234567001"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Tipo de cliente *
            </label>
            <select
              data-testid="new-client-type-select"
              value={newClientType}
              onChange={(e) => setNewClientType(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            >
              {OFFICIAL_CLIENT_TYPES.map((typeOption) => (
                <option key={typeOption.code} value={typeOption.label}>
                  {typeOption.code} — {typeOption.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Razón social
            </label>
            <input
              type="text"
              data-testid="new-client-razon-input"
              value={newClientRazon}
              onChange={(e) => setNewClientRazon(e.target.value)}
              placeholder="Opcional"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Dirección *
          </label>
          <input
            type="text"
            required
            data-testid="new-client-address-input"
            value={newClientAddress}
            onChange={(e) => setNewClientAddress(e.target.value)}
            placeholder="Calle principal, intersección y sector"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Ciudad
            </label>
            <input
              type="text"
              data-testid="new-client-city-input"
              value={newClientCity}
              onChange={(e) => setNewClientCity(e.target.value)}
              placeholder="Guayaquil"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Contacto
            </label>
            <input
              type="text"
              data-testid="new-client-contact-input"
              value={newClientContact}
              onChange={(e) => setNewClientContact(e.target.value)}
              placeholder="Nombre del contacto"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Teléfono / WhatsApp
            </label>
            <input
              type="tel"
              data-testid="new-client-phone-input"
              value={newClientPhone}
              onChange={(e) => setNewClientPhone(e.target.value)}
              placeholder="099..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Cupo de crédito ($ USD)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            data-testid="new-client-credit-input"
            value={newClientCreditUsd}
            onChange={(e) => setNewClientCreditUsd(e.target.value)}
            placeholder="0.00"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-base sm:text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 geo-safe-bottom">
          <button
            type="button"
            onClick={() => setIsCreateClientModalOpen(false)}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            data-testid="submit-create-client-btn"
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            Guardar cliente
          </button>
        </div>
      </form>
    </ModalShell>
  );

  if (!activeClient) {
    return (
      <div
        data-testid="clients-zero-state"
        className="w-full flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400"
      >
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 shadow-xs space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Cartera de clientes lista desde cero
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Aún no hay clientes registrados. Crea tu primer cliente real o registra una visita en campo para comenzar a operar en tiempo real.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onCreateClient && (
              <button
                type="button"
                data-testid="open-create-client-modal-btn"
                onClick={handleOpenCreateClientModal}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Nuevo cliente</span>
              </button>
            )}
            {onOpenRegisterVisitModal && activePermissions.registrarCerrarVisita && (
              <button
                type="button"
                onClick={onOpenRegisterVisitModal}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <MapPin className="w-4 h-4" />
                <span>Registrar visita</span>
              </button>
            )}
          </div>
        </div>
        {createClientModalNode}
      </div>
    );
  }

  const creditUsagePercent =
    activeClient.cupoCreditoUsd > 0
      ? Math.min(
          100,
          Math.round(
            ((activeClient.cupoCreditoUsd - activeClient.saldoDisponibleUsd) /
              activeClient.cupoCreditoUsd) *
              100
          )
        )
      : 0;

  const cleanPhoneDigits = (activeClient.contactoTelefono || '').replace(/[^\d]/g, '');
  const whatsappNumber = cleanPhoneDigits.startsWith('0')
    ? `593${cleanPhoneDigits.slice(1)}`
    : cleanPhoneDigits;

  return (
    <div className="w-full max-w-full flex-1 min-h-0 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-hidden">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-6">
        {/* =====================================================================
            1. HERO CARD LIMPIO DEL CLIENTE ACTIVO (O CONSOLIDADO GENERAL)
            ===================================================================== */}
        <section
          data-testid="client-hero-card"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            {/* Identidad y Contacto del Cliente */}
            <div className="space-y-2.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 px-2.5 py-0.5 rounded-lg">
                  {activeClient.codigoLatinaSoft}
                </span>
                <span className="font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-lg">
                  {activeClient.categoria}
                </span>
                <span className="text-slate-500 dark:text-slate-400 font-mono">
                  RUC: <strong className="text-slate-800 dark:text-slate-100">{activeClient.ruc}</strong>
                </span>
                {!isAllClientsConsolidatedMode && (
                  <button
                    type="button"
                    onClick={() => onSelectClient('ALL')}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white text-[11px] font-semibold px-2 py-0.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="Deseleccionar cliente y ver el consolidado de toda la cartera"
                  >
                    <X className="w-3 h-3" />
                    <span>Ver Consolidado</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {activeClient.razonSocial}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>
                    {activeClient.ciudad} — {activeClient.sector}
                  </span>
                </span>

                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>
                    {activeClient.contactoNombre}
                    {activeClient.contactoTelefono ? ` · ${activeClient.contactoTelefono}` : ''}
                  </span>
                </span>

                {/* Accesos directos a Llamar y WhatsApp cuando hay teléfono válido */}
                {!isAllClientsConsolidatedMode && cleanPhoneDigits.length >= 7 && (
                  <div className="inline-flex items-center gap-2">
                    <a
                      href={`tel:${cleanPhoneDigits}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>Llamar</span>
                    </a>
                    <a
                      href={`https://wa.me/${whatsappNumber}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30 text-xs font-semibold transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  </div>
                )}
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 pt-0.5">
                Ejecutivo asignado:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {activeClient.executiveName}
                </strong>{' '}
                · Supervisor: {activeClient.supervisorName}
              </div>
            </div>

            {/* Acciones Principales del Hero */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
              {onCreateClient && (
                <button
                  type="button"
                  data-testid="open-create-client-modal-btn"
                  onClick={handleOpenCreateClientModal}
                  className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Nuevo Cliente</span>
                </button>
              )}
              <button
                type="button"
                data-testid="open-portfolio-drawer-btn"
                onClick={() => setIsPortfolioDrawerOpen(true)}
                className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Cambiar Cliente ({clients.length})</span>
              </button>

              {(activePermissions.mapaSatelital || activePermissions.registrarCerrarVisita) && (
                <button
                  type="button"
                  data-testid="hero-start-visit-maps-btn"
                  onClick={() => {
                    if (activePermissions.mapaSatelital) {
                      onNavigateToClientOnMap(
                        selectedIndividualClient || visibleClients[0] || activeClient
                      );
                    } else if (onOpenRegisterVisitModal) {
                      onOpenRegisterVisitModal();
                    }
                  }}
                  className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs sm:text-sm shadow-sm shadow-amber-500/20 flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer whitespace-nowrap"
                >
                  <MapPin className="w-4 h-4 shrink-0" />
                  <span>
                    {activePermissions.mapaSatelital
                      ? 'Iniciar Visita / Google Maps'
                      : 'Registrar Visita'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* =====================================================================
            2. 4 TARJETAS KPI INTERACTIVAS (CLICABLES CON EFECTO HOVER)
            ===================================================================== */}
        <section
          aria-label="Indicadores Clave del Cliente"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {/* KPI 1: Cupo de Crédito */}
          {activePermissions.verCupoSaldoCredito ? (
            <button
              type="button"
              data-testid="kpi-credit-limit-card"
              onClick={() => {
                if (activePermissions.facturasCobros) setIsInvoicesModalOpen(true);
              }}
              className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {isAllClientsConsolidatedMode ? 'Cupo Consolidado' : 'Cupo de Crédito'}
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-amber-500 transition-colors" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                ${activeClient.cupoCreditoUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Uso actual de línea</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    {creditUsagePercent}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-slate-700 dark:bg-slate-300 rounded-full transition-all"
                    style={{ width: `${creditUsagePercent}%` }}
                  />
                </div>
              </div>
            </button>
          ) : (
            <div
              data-testid="credit-kpi-restricted"
              className="bg-slate-100/80 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-5 flex flex-col justify-between gap-2 text-slate-500 dark:text-slate-400"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Cupo de Crédito</span>
                <Lock className="w-4 h-4 text-slate-400" />
              </div>
              <div className="text-sm font-bold text-slate-600 dark:text-slate-300">
                Restringido por perfil
              </div>
              <div className="text-[11px]">
                Dato financiero oculto en la configuración activa.
              </div>
            </div>
          )}

          {/* KPI 2: Saldo Disponible */}
          {activePermissions.verCupoSaldoCredito ? (
            <button
              type="button"
              data-testid="kpi-available-balance-card"
              onClick={() => setIsHistory12MModalOpen(true)}
              className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-500/40 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Saldo Disponible
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-emerald-500 transition-colors" />
              </div>
              <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums tracking-tight">
                ${activeClient.saldoDisponibleUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1">
                  <Wallet className="w-3.5 h-3.5" />
                  Habilitado para pedidos
                </span>
                <span className="text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200 font-medium">
                  Ver 12M
                </span>
              </div>
            </button>
          ) : (
            <div className="bg-slate-100/80 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-5 flex flex-col justify-between gap-2 text-slate-500 dark:text-slate-400">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Saldo Disponible</span>
                <Lock className="w-4 h-4 text-slate-400" />
              </div>
              <div className="text-sm font-bold text-slate-600 dark:text-slate-300">
                Restringido por perfil
              </div>
              <div className="text-[11px]">
                Consulte con Supervisión o Cobranza.
              </div>
            </div>
          )}

          {/* KPI 3: Valor en Riesgo (Inactivos) -> Abre Inteligencia Comercial en Tab A */}
          {activePermissions.inteligenciaComercial && (
            <button
              type="button"
              data-testid="kpi-value-at-risk-btn"
              onClick={() => openIntelligenceOnTab('INACTIVOS_FUGA')}
              className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-red-300 dark:hover:border-red-500/40 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Valor en Riesgo (Inactivos)
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-red-500 transition-colors" />
              </div>
              <div className="text-2xl font-extrabold text-red-600 dark:text-red-400 tabular-nums tracking-tight">
                ${subgroupIntelligence.totalValueAtRiskUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                <span className="text-xs font-semibold text-slate-400 ml-1">/mes</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-red-600 dark:text-red-400 font-medium flex items-center gap-1">
                  <TrendingDown className="w-3.5 h-3.5" />
                  {subgroupIntelligence.inactiveProducts.length} SKUs sin compra
                </span>
                <span className="text-slate-400 group-hover:text-red-600 dark:group-hover:text-red-400 font-medium">
                  Recuperar
                </span>
              </div>
            </button>
          )}

          {/* KPI 4: Expansión Mismo Subgrupo -> Abre Inteligencia Comercial en Tab B */}
          {activePermissions.inteligenciaComercial && (
            <button
              type="button"
              data-testid="kpi-subgroup-expansion-btn"
              onClick={() => openIntelligenceOnTab('EXPANSION_SUBGRUPO')}
              className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-500/40 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Expansión Mismo Subgrupo
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-amber-500 transition-colors" />
              </div>
              <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums tracking-tight">
                +${subgroupIntelligence.totalSubgroupExpansionMonthlyUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                <span className="text-xs font-semibold text-slate-400 ml-1">/mes</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  {totalSuggestedSubgroupSkus} SKUs en {subgroupIntelligence.subgroupExpansions.length} subgrupos
                </span>
                <span className="text-slate-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 font-medium">
                  Explorar
                </span>
              </div>
            </button>
          )}
        </section>

        {/* =====================================================================
            3. BARRA DE ACCESOS RÁPIDOS A MÓDULOS EN MODAL / VENTANA EMERGENTE
            ===================================================================== */}
        <section
          aria-label="Accesos Rápidos de Gestión Comercial"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5"
        >
          {/* Botón 1: Historial 12M */}
          <button
            type="button"
            data-testid="quick-action-history-12m"
            onClick={() => setIsHistory12MModalOpen(true)}
            className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-500/50 rounded-2xl p-4 flex items-center gap-3.5 text-left transition-all shadow-xs hover:shadow-sm cursor-pointer"
          >
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                Historial 12M
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                ${rankedPurchases12M.totals.totalSalesUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} · {rankedPurchases12M.items.length} SKUs
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          {/* Botón 2: Inteligencia Comercial */}
          {activePermissions.inteligenciaComercial && (
            <button
              type="button"
              data-testid="quick-action-intelligence"
              onClick={() => openIntelligenceOnTab('INACTIVOS_FUGA')}
              className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-500/50 rounded-2xl p-4 flex items-center gap-3.5 text-left transition-all shadow-xs hover:shadow-sm cursor-pointer"
            >
              <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Rocket className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                  Inteligencia Comercial
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {subgroupIntelligence.inactiveProducts.length} fuga · {totalSuggestedSubgroupSkus} oportunidades
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          )}

          {/* Botón 3: Facturas / Cobros */}
          {activePermissions.facturasCobros && (
            <button
              type="button"
              data-testid="quick-action-invoices"
              onClick={() => setIsInvoicesModalOpen(true)}
              className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-500/50 rounded-2xl p-4 flex items-center gap-3.5 text-left transition-all shadow-xs hover:shadow-sm cursor-pointer"
            >
              <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                  Facturas / Cobros
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  ${clientReceivablesKpis.totalPortfolioUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} · {scopedClientInvoices.length} fact.
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          )}

          {/* Botón 4: + Registrar / Cerrar Visita */}
          {activePermissions.registrarCerrarVisita && (
            <button
              type="button"
              data-testid="quick-action-register-visit"
              onClick={() => {
                if (onOpenRegisterVisitModal) {
                  onOpenRegisterVisitModal();
                } else {
                  onNavigateToClientOnMap(
                    selectedIndividualClient || visibleClients[0] || activeClient
                  );
                }
              }}
              className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-500/50 rounded-2xl p-4 flex items-center gap-3.5 text-left transition-all shadow-xs hover:shadow-sm cursor-pointer"
            >
              <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                  Registrar / Cerrar Visita
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Check-in GPS y evidencia en campo
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          )}
        </section>

        {/* =====================================================================
            4. RESUMEN EJECUTIVO LIGERO (SIN SOBRECARGA VISUAL)
            ===================================================================== */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Resumen Top 4 Productos 12M */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Principales Productos Comprados (12M)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Mix Latina ${rankedPurchases12M.totals.latinaSalesUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} · Induless ${rankedPurchases12M.totals.indulessSalesUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsHistory12MModalOpen(true)}
                className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Ver tabla completa</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {rankedPurchases12M.items.slice(0, 4).map((item) => (
                <div
                  key={item.sku}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {item.productName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                      <span className="font-mono">{item.sku}</span>
                      <span>·</span>
                      <span>{item.subgrupo}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        Últ. ${(Number(item.lastUnitPriceSoldUsd) || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-slate-900 dark:text-white tabular-nums">
                      ${item.totalSalesUsd12M.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {item.totalQuantity12M.toLocaleString('en-US')} {item.unitLabel}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Resumen Oportunidades y Alertas Prioritarias */}
          {activePermissions.inteligenciaComercial && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Enfoque Recomendado para la Visita de Hoy
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Prioridades de recuperación y expansión Latina &amp; Induless
                </p>
              </div>
              <button
                type="button"
                onClick={() => openIntelligenceOnTab('INACTIVOS_FUGA')}
                className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Abrir análisis</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {subgroupIntelligence.inactiveProducts.slice(0, 2).map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-red-50/60 dark:bg-red-950/20 border border-red-200/70 dark:border-red-900/50 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                      Reactivar · {item.daysWithoutPurchase} días sin comprar
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                      {item.productName}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-red-600 dark:text-red-400 tabular-nums">
                      ${item.valueAtRiskUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}/mes
                    </div>
                    <button
                      type="button"
                      onClick={() => openIntelligenceOnTab('INACTIVOS_FUGA')}
                      className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                    >
                      Ver detalle
                    </button>
                  </div>
                </div>
              ))}

              {subgroupIntelligence.subgroupExpansions.slice(0, 2).map((grp) => {
                const topSug = grp.suggestedSameSubgroupProducts[0];
                if (!topSug) return null;
                return (
                  <div
                    key={topSug.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        Expansión · {grp.subgrupo}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                        {topSug.productName}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +${topSug.estimatedMonthlyOpportunityUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}/mes
                      </div>
                      <button
                        type="button"
                        onClick={() => openIntelligenceOnTab('EXPANSION_SUBGRUPO')}
                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        Cotizar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          )}
        </section>
      </div>

      {/* =========================================================================
          DRAWER LATERAL IZQUIERDO: CARTERA DE CLIENTES (SE AUTO-CIERRA AL ELEGIR)
          ========================================================================= */}
      <SlideOverDrawer
        isOpen={isPortfolioDrawerOpen}
        onClose={() => setIsPortfolioDrawerOpen(false)}
        side="left"
        title="Cartera de Clientes"
        subtitle={`${visibleClients.length} cuentas disponibles en tu alcance`}
        icon={<Building2 className="w-5 h-5" />}
        widthClass="max-w-md"
        testId="portfolio-left-drawer"
      >
        <div className="p-4 space-y-3.5">
          {/* Botón Ver Todos los Clientes / Consolidado */}
          <button
            type="button"
            onClick={() => {
              onSelectClient('ALL');
              setIsPortfolioDrawerOpen(false);
            }}
            className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
              isAllClientsConsolidatedMode
                ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500 hover:bg-amber-600 border-amber-500 text-slate-950 shadow-xs'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>Deseleccionar Cliente / Ver Todos los Clientes</span>
          </button>

          {/* Buscador */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              placeholder="Buscar Razón Social, RUC, Código o Ciudad..."
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-base sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
            />
          </div>

          {/* Filtros de estado: Todos, Activos, Fuga, Cobro */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-200/60 dark:bg-slate-800/80 p-1 rounded-xl">
            {(['TODOS', 'ACTIVO', 'EN_RIESGO_FUGA', 'SEGUIMIENTO_COBRO'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setAttentionStatusFilter(st)}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  attentionStatusFilter === st
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {st === 'TODOS'
                  ? 'Todos'
                  : st === 'ACTIVO'
                  ? 'Activos'
                  : st === 'EN_RIESGO_FUGA'
                  ? 'Fuga'
                  : 'Cobro'}
              </button>
            ))}
          </div>

          {/* Lista de Clientes */}
          <div className="space-y-2">
            {visibleClients.map((cli) => {
              const isSelected = selectedIndividualClient?.id === cli.id;
              const cliTotal12M = cli.purchases12M.reduce((s, p) => s + p.totalSalesUsd12M, 0);
              return (
                <button
                  key={cli.id}
                  type="button"
                  data-testid={`drawer-client-item-${cli.id}`}
                  onClick={() => handleSelectClientFromDrawer(cli.id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-1.5 ${
                    isSelected
                      ? 'bg-amber-50/80 dark:bg-amber-500/15 border-amber-400 dark:border-amber-500 shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {cli.razonSocial}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {cli.ciudad} · {cli.sector}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                        isSelected
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : cli.estadoAtencion === 'ACTIVO'
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : cli.estadoAtencion === 'EN_RIESGO_FUGA'
                          ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
                          : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {isSelected
                        ? 'Activo'
                        : cli.estadoAtencion === 'ACTIVO'
                        ? 'Activo'
                        : cli.estadoAtencion === 'EN_RIESGO_FUGA'
                        ? 'Fuga'
                        : 'Cobro'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-mono">RUC: {cli.ruc}</span>
                    <strong className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">
                      12M: ${cliTotal12M.toLocaleString('en-US')}
                    </strong>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </SlideOverDrawer>

      {/* =========================================================================
          MODAL AMPLIO: HISTORIAL DE COMPRAS 12 MESES (CUADRO 1 COMPLETO)
          ========================================================================= */}
      <ModalShell
        isOpen={isHistory12MModalOpen}
        onClose={() => setIsHistory12MModalOpen(false)}
        title="Historial de Compras — Últimos 12 Meses"
        subtitle={`${activeClient.razonSocial} · Ranking de Mayor a Menor con Subgrupo y Último Precio Vendido`}
        icon={<BarChart3 className="w-5 h-5" />}
        maxWidthClass="max-w-7xl"
        testId="modal-history-12m"
        headerActions={
          activePermissions.exportarHistorial12M ? (
            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                data-testid="export-12m-pdf-btn"
                onClick={() =>
                  exportClientCommercialAnalysisPdf(
                    activeClient,
                    rankedPurchases12M.items,
                    rankedPurchases12M.totals,
                    classicOpportunityAnalysis.all
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Exportar PDF 12M</span>
              </button>
              <button
                type="button"
                data-testid="export-12m-csv-btn"
                onClick={() =>
                  exportClientPurchases12MCsv(
                    activeClient,
                    rankedPurchases12M.items,
                    rankedPurchases12M.totals
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Exportar CSV</span>
              </button>
            </div>
          ) : undefined
        }
      >
        <div className="space-y-4">
          {/* Controles de Ordenamiento, Subgrupo y Marca */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1 mr-1">
                <ArrowDownWideNarrow className="w-4 h-4 text-amber-500" />
                Ordenar:
              </span>
              <button
                type="button"
                onClick={() => setSortBy12M('VALOR_DESC')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  sortBy12M === 'VALOR_DESC'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                Mayor Valor ($ USD)
              </button>
              <button
                type="button"
                onClick={() => setSortBy12M('CANTIDAD_DESC')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  sortBy12M === 'CANTIDAD_DESC'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                Mayor Cantidad
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Subgrupo */}
              <div className="flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  aria-label="Filtrar por Subgrupo"
                  value={subgrupoFilter12M}
                  onChange={(e) =>
                    setSubgrupoFilter12M(e.target.value as 'TODOS' | ProductSubgroup)
                  }
                  className="max-w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base sm:text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="TODOS">
                    Todos los Subgrupos ({ALL_PRODUCT_SUBGROUPS.length})
                  </option>
                  {ALL_PRODUCT_SUBGROUPS.map((sg) => (
                    <option key={sg} value={sg}>
                      {sg}
                    </option>
                  ))}
                </select>
              </div>

              {/* Marca */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                {(['TODOS', 'LATINA', 'INDULESS'] as const).map((brand) => (
                  <button
                    key={brand}
                    type="button"
                    onClick={() => setBrandFilter12M(brand)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      brandFilter12M === brand
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {brand}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Botones de exportación en móvil */}
          {activePermissions.exportarHistorial12M && (
            <div className="flex sm:hidden items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportClientCommercialAnalysisPdf(
                    activeClient,
                    rankedPurchases12M.items,
                    rankedPurchases12M.totals,
                    classicOpportunityAnalysis.all
                  )
                }
                className="flex-1 min-h-[44px] py-2 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF 12M</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportClientPurchases12MCsv(
                    activeClient,
                    rankedPurchases12M.items,
                    rankedPurchases12M.totals
                  )
                }
                className="flex-1 min-h-[44px] py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          )}

          {/* Tabla Cómoda y Espaciosa */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
            <div className="w-full overflow-x-auto geo-touch-scroll">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-3">Pos.</th>
                    <th className="py-3 px-3">SKU</th>
                    <th className="py-3 px-3">Producto</th>
                    <th className="py-3 px-3">Marca</th>
                    <th className="py-3 px-3">Subgrupo</th>
                    <th className="py-3 px-3 text-right">Cantidad (12M)</th>
                    <th className="py-3 px-3 text-right">Último Precio ($)</th>
                    <th className="py-3 px-3 text-right">Valor Venta ($ 12M)</th>
                    <th className="py-3 px-3 text-right">% Part.</th>
                    <th className="py-3 px-3">Tendencia 12M</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {rankedPurchases12M.items.map((item) => {
                    const maxMonth = Math.max(...item.monthlyTrendUnits, 1);
                    return (
                      <tr
                        key={item.sku}
                        className={`transition-colors ${
                          item.stoppedBuyingLast60To90Days
                            ? 'bg-red-50/40 dark:bg-red-950/15 hover:bg-red-50/80 dark:hover:bg-red-950/25'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-3 font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                          #{item.rankPosition}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {item.sku}
                        </td>
                        <td className="py-3 px-3 min-w-[200px]">
                          <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                            {item.productName}
                          </div>
                          <div className="text-[11px] text-slate-400">{item.productLine}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              item.brand === 'LATINA'
                                ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30'
                                : 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30'
                            }`}
                          >
                            {item.brand}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-slate-700 dark:text-slate-200 font-medium">
                          {item.subgrupo}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                          {item.totalQuantity12M.toLocaleString('en-US')}{' '}
                          <span className="text-[11px] font-normal text-slate-400">
                            {item.unitLabel}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="font-bold text-slate-900 dark:text-sky-300 tabular-nums">
                            ${(Number(item.lastUnitPriceSoldUsd) || 0).toFixed(2)}{' '}
                            <span className="text-slate-400 font-normal text-[11px]">
                              · {item.lastSaleFormattedDate}
                            </span>
                          </div>
                          {item.stoppedBuyingLast60To90Days && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400">
                              <TrendingDown className="w-3 h-3" /> {item.daysWithoutPurchase}d sin compra
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                          ${item.totalSalesUsd12M.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                          <div className="font-semibold text-slate-700 dark:text-slate-200">
                            {item.sharePercentage}%
                          </div>
                          <div className="w-14 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden ml-auto mt-1">
                            <div
                              className="h-full bg-amber-500 rounded-full"
                              style={{ width: `${Math.min(100, item.sharePercentage)}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div
                            className="flex items-end gap-0.5 h-7 w-24"
                            title={`Unidades M1..M12: ${item.monthlyTrendUnits.join(', ')}`}
                          >
                            {item.monthlyTrendUnits.map((val, idx) => {
                              const heightPct =
                                val > 0 ? Math.max(18, Math.round((val / maxMonth) * 100)) : 8;
                              const isLast3 = idx >= 9;
                              return (
                                <div
                                  key={idx}
                                  style={{ height: `${heightPct}%` }}
                                  className={`flex-1 rounded-t ${
                                    val === 0
                                      ? 'bg-red-400/70'
                                      : isLast3
                                      ? 'bg-emerald-500'
                                      : 'bg-sky-400/80'
                                  }`}
                                />
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-900 dark:text-white">
                    <td colSpan={5} className="py-3.5 px-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="uppercase text-slate-700 dark:text-amber-400">
                          Totales 12 Meses
                        </span>
                        <span className="text-slate-500 dark:text-slate-300 font-medium tabular-nums">
                          LATINA: ${rankedPurchases12M.totals.latinaSalesUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-slate-500 dark:text-slate-300 font-medium tabular-nums">
                          INDULESS: ${rankedPurchases12M.totals.indulessSalesUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                      {rankedPurchases12M.totals.totalQuantity.toLocaleString('en-US')} unid.
                    </td>
                    <td className="py-3.5 px-3 text-right text-slate-400 font-normal text-[11px]">
                      Precio facturado
                    </td>
                    <td className="py-3.5 px-3 text-right text-emerald-700 dark:text-emerald-400 text-sm tabular-nums whitespace-nowrap">
                      ${rankedPurchases12M.totals.totalSalesUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums">100%</td>
                    <td className="py-3.5 px-3 text-right text-slate-500 dark:text-slate-400 font-medium">
                      {rankedPurchases12M.items.length} SKUs
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      </ModalShell>

      {/* =========================================================================
          MODAL INTERACTIVO CON PESTAÑAS: INTELIGENCIA COMERCIAL (CUADRO 2)
          ========================================================================= */}
      <ModalShell
        isOpen={isIntelligenceModalOpen}
        onClose={() => setIsIntelligenceModalOpen(false)}
        title="Inteligencia Comercial — Potencialización Latina & Induless"
        subtitle={activeClient.razonSocial}
        icon={<Rocket className="w-5 h-5" />}
        maxWidthClass="max-w-5xl"
        testId="modal-commercial-intelligence"
      >
        <div className="space-y-4">
          {/* Pestañas Limpias A y B + Filtros */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Secciones de Inteligencia Comercial"
              className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={intelligenceTab === 'INACTIVOS_FUGA'}
                data-testid="intel-tab-churn"
                onClick={() => setIntelligenceTab('INACTIVOS_FUGA')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  intelligenceTab === 'INACTIVOS_FUGA'
                    ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>A) Dejó de Comprar ({filteredInactiveProducts.length})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={intelligenceTab === 'EXPANSION_SUBGRUPO'}
                data-testid="intel-tab-expansion"
                onClick={() => setIntelligenceTab('EXPANSION_SUBGRUPO')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  intelligenceTab === 'EXPANSION_SUBGRUPO'
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 font-bold shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>B) Oportunidades Mismo Subgrupo ({filteredSubgroupExpansions.length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                aria-label="Filtrar oportunidades por subgrupo"
                value={opportunitySubgrupoFilter}
                onChange={(e) =>
                  setOpportunitySubgrupoFilter(e.target.value as 'TODOS' | ProductSubgroup)
                }
                className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500 cursor-pointer"
              >
                <option value="TODOS">Todos los Subgrupos</option>
                {ALL_PRODUCT_SUBGROUPS.map((sg) => (
                  <option key={sg} value={sg}>
                    {sg}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                {(['TODOS', 'LATINA', 'INDULESS'] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setOpportunityBrandFilter(b)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      opportunityBrandFilter === b
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* PESTAÑA A: DEJÓ DE COMPRAR (ALERTA DE FUGA) */}
          {intelligenceTab === 'INACTIVOS_FUGA' && (
            <div className="space-y-3">
              {filteredInactiveProducts.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                  No se detectan productos inactivos (&gt;45 días) en el filtro actual.
                </div>
              ) : (
                filteredInactiveProducts.map((item) => {
                  const isCommitted = Boolean(item.committedInVisit);
                  return (
                    <div
                      key={item.id}
                      className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 font-semibold border border-red-200 dark:border-red-500/30">
                              {item.daysWithoutPurchase} días sin comprar
                            </span>
                            <span className="font-bold text-slate-600 dark:text-slate-300">
                              {item.brand}
                            </span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="text-slate-600 dark:text-slate-300 font-medium">
                              {item.subgrupo}
                            </span>
                          </div>
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                            {item.productName}
                          </h3>
                          <div className="text-xs font-mono text-slate-400">{item.sku}</div>
                        </div>

                        <div className="sm:text-right shrink-0">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Valor mensual en riesgo
                          </div>
                          <div className="text-lg font-extrabold text-red-600 dark:text-red-400 tabular-nums">
                            ${item.valueAtRiskUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Última Compra
                          </span>
                          <strong className="text-slate-900 dark:text-white">
                            {item.lastSaleFormattedDate}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Días Inactivo
                          </span>
                          <strong className="text-red-600 dark:text-red-400 tabular-nums">
                            {item.daysWithoutPurchase} días
                          </strong>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Último Precio Vendido
                          </span>
                          <strong className="text-slate-900 dark:text-sky-300 tabular-nums">
                            ${(Number(item.lastUnitPriceSoldUsd) || 0).toFixed(2)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                            Promedio Habitual
                          </span>
                          <strong className="text-slate-900 dark:text-amber-300 tabular-nums">
                            {item.avgMonthlyQtySold ?? 0} {item.unitLabel || 'u.'}/mes
                          </strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        {isCommitted ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-4 h-4" />
                            Incluido en Gestión / Cotización ({item.committedAt})
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            Referencia de reactivación: ${(Number(item.lastUnitPriceSoldUsd) || 0).toFixed(2)} por unidad
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleCommitInactiveProduct(item)}
                          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isCommitted
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-xs'
                          }`}
                        >
                          <PlusCircle className="w-4 h-4 shrink-0" />
                          <span>
                            {isCommitted
                              ? 'En Gestión / Cotización'
                              : 'Incluir en Gestión / Cotización'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* PESTAÑA B: OPORTUNIDADES MISMO SUBGRUPO */}
          {intelligenceTab === 'EXPANSION_SUBGRUPO' && (
            <div className="space-y-4">
              {filteredSubgroupExpansions.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                  No hay oportunidades de expansión adicionales en el filtro actual.
                </div>
              ) : (
                filteredSubgroupExpansions.map((group) => (
                  <div
                    key={group.subgrupo}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-xs font-bold">
                          Subgrupo: {group.subgrupo}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {group.productLine}
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {group.suggestedSameSubgroupProducts.length} sugeridos hoy
                      </span>
                    </div>

                    {/* Lo que compra actualmente en este Subgrupo */}
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Historial del cliente en este subgrupo:
                      </div>
                      {group.clientCurrentOrPastProducts.map((curr) => (
                        <div
                          key={curr.sku}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-slate-500 dark:text-amber-300">
                              {curr.sku}
                            </span>
                            <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {curr.productName}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                              Últ. ${(Number(curr.lastUnitPriceSoldUsd) || 0).toFixed(2)} ({curr.lastSaleFormattedDate})
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md font-semibold ${
                                curr.status === 'DEJO_DE_COMPRAR'
                                  ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
                                  : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {curr.status === 'DEJO_DE_COMPRAR' ? 'Inactivo' : 'Activo'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Sugeridos para venderle hoy */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {group.suggestedSameSubgroupProducts.map((sug) => {
                        const isCommitted = Boolean(sug.committedInVisit);
                        return (
                          <div
                            key={sug.id}
                            className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/70 flex flex-col justify-between gap-3"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                    {sug.sku}
                                  </span>
                                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                                    {sug.brand}
                                  </span>
                                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                    Margen {sug.estimatedMarginPercent}%
                                  </span>
                                </div>
                                <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  +${sug.estimatedMonthlyOpportunityUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}/mes
                                </span>
                              </div>
                              <div className="text-sm font-bold text-slate-900 dark:text-white">
                                {sug.productName}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                <span>
                                  Precio ref.:{' '}
                                  <strong className="text-slate-800 dark:text-slate-100">
                                    ${(Number(sug.referenceListPriceUsd) || 0).toFixed(2)}
                                  </strong>
                                </span>
                                <span>·</span>
                                <span>
                                  Meta:{' '}
                                  <strong className="text-slate-800 dark:text-slate-100">
                                    {sug.suggestedGoalQty} {sug.unitLabel}/mes
                                  </strong>
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                              {isCommitted ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Cotizado ({sug.committedAt})
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  Listo para presentar al cliente
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => handleCommitSubgroupSuggested(sug)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                                  isCommitted
                                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                                    : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                                }`}
                              >
                                <PlusCircle className="w-3.5 h-3.5" />
                                <span>{isCommitted ? 'En Gestión' : 'Cotizar'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </ModalShell>

      {/* =========================================================================
          MODAL RÁPIDO: FACTURAS POR VENCER Y SEGUIMIENTO DE COBROS DEL CLIENTE
          ========================================================================= */}
      <ModalShell
        isOpen={isInvoicesModalOpen}
        onClose={() => setIsInvoicesModalOpen(false)}
        title="Facturas por Vencer y Seguimiento de Cobros"
        subtitle={`Consulta rápida sobre ${activeClient.razonSocial}`}
        icon={<CreditCard className="w-5 h-5" />}
        maxWidthClass="max-w-7xl"
        testId="modal-client-invoices"
      >
        <ReceivablesCollectionsView
          embeddedInModal
          invoices={scopedClientInvoices}
          clients={clients}
          scopeLabel={activeClient.razonSocial}
          currentUserName={currentUserName}
          currentUserRole={currentUserRole}
          onRegisterInvoiceFollowUp={
            onRegisterInvoiceFollowUp ||
            (() => {
              // Fallback no-op when handler not provided
            })
          }
          onUpdateClientPhone={onUpdateClientPhone}
        />
      </ModalShell>

      {createClientModalNode}
    </div>
  );
};
