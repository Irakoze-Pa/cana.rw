import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";

import MainLayout from "@/layouts/MainLayout";

// =====================================================
// PUBLIC PAGES
// =====================================================

const Home = lazy(() => import("@/pages/Home"));
import NotFound from "@/pages/NotFound";
import AppErrorPage from "@/pages/AppErrorPage";
import ProtectedRoutes from "@/routes/ProtectedRoutes";
import AdminRoutes from "@/routes/AdminRoutes";
import ServicesRoutes from "@/routes/ServicesRoutes";

// =====================================================
// CANA GROUP FEATURES
// =====================================================

const About = lazy(() => import("@/features/about"));
const Team = lazy(() => import("@/features/team"));
const Projects = lazy(() => import("@/features/projects"));
const Contact = lazy(() => import("@/features/contact"));

// =====================================================
// DASHBOARD LAYOUTS
// =====================================================

import CustomerDashboardLayout from "@/modules/dashboard/layouts/CustomerDashboardLayout";
import ManagementLayout from "@/modules/dashboard/layouts/ManagementLayout";
import ServicesManagementLayout from "@/modules/cana-services/layouts/ServicesManagementLayout";

// =====================================================
// DASHBOARD PAGES
// =====================================================

const CustomerDashboard = lazy(() => import("@/modules/dashboard/pages/CustomerDashboard"));
const CustomerQuotationsPage = lazy(() => import("@/modules/dashboard/pages/CustomerQuotationsPage"));
const CustomerOrdersPage = lazy(() => import("@/modules/dashboard/pages/CustomerOrdersPage"));
const CustomerOrderRequestPage = lazy(() => import("@/modules/dashboard/pages/CustomerOrderRequestPage"));
const AdminDashboard = lazy(() => import("@/modules/dashboard/pages/AdminDashboard"));
const ServicesDashboardPage = lazy(() => import("@/modules/management/services/ServicesDashboardPage"));
const TransportOperationsPage = lazy(() => import("@/modules/cana-services/pages/TransportOperationsPage"));
const ServiceCustomersPage = lazy(() => import("@/modules/cana-services/pages/ServiceCustomersPage"));
const ServicesReportsPage = lazy(() => import("@/modules/cana-services/pages/ServicesReportsPage"));
const ServicesFinancePage = lazy(() => import("@/modules/cana-services/pages/ServicesFinancePage"));
const ServicesStaffPage = lazy(() => import("@/modules/cana-services/pages/ServicesStaffPage"));

// =====================================================
// MANAGEMENT PAGES
// =====================================================

// Products
const ProductsPage = lazy(() => import("@/modules/management/products/ProductsPage"));

// Suppliers
const SuppliersPage = lazy(() => import("@/modules/management/suppliers/pages/SuppliersPage"));

// Raw Materials
const RawMaterialsPage = lazy(() => import("@/modules/management/rawMaterial/pages/RawMaterialsPage"));
const RawMaterialLotsPage = lazy(() => import("@/modules/management/rawMaterial/pages/RawMaterialLotsPage"));
const SupplierMaterialOffersPage = lazy(() => import("@/modules/management/rawMaterial/pages/SupplierMaterialOffersPage"));

// =====================================================
// INVENTORY MODULE
// =====================================================

const InventoryPage = lazy(() => import("@/modules/management/inventory/pages/InventoryPage"));
const InventoryLedgerPage = lazy(() => import("@/modules/management/inventory/pages/InventoryLedgerPage"));
const FinishedGoodsPage = lazy(() => import("@/modules/management/inventory/pages/FinishedGoodsPage"));

// =====================================================
// FORMULA MODULE
// =====================================================

const FormulasPage = lazy(() => import("@/modules/management/formula/pages/FormulaPage"));

// =====================================================
// PRODUCTION MODULE
// =====================================================

const ProductionBatchesPage = lazy(() => import("@/modules/management/production/pages/ProductionBatchesPage"));
const ProductionWorkspacePage = lazy(() => import("@/modules/management/production/pages/ProductionWorkspacePage"));
const MaterialRequirementsPage = lazy(() => import("@/modules/management/production/pages/MaterialRequirementsPage"));
const ProductionCostRegisterPage = lazy(() => import("@/modules/management/production/pages/ProductionCostRegisterPage"));
const SalesOrdersPage = lazy(() => import("@/modules/management/sales/SalesOrdersPage"));
const SalesWorkspacePage = lazy(() => import("@/modules/management/sales/SalesWorkspacePage"));
const QuotationsPage = lazy(() => import("@/modules/management/sales/QuotationsPage"));
const ProformaBuilderPage = lazy(() => import("@/modules/management/sales/ProformaBuilderPage"));
const BillingPage = lazy(() => import("@/modules/management/billing/BillingPage"));
const UsersPage = lazy(() => import("@/modules/management/users/UsersPage"));
const ProfileSettingsPage = lazy(() => import("@/modules/management/users/ProfileSettingsPage"));
const SettingsHubPage = lazy(() => import("@/modules/management/users/SettingsHubPage"));
const StaffPaymentsPage = lazy(() => import("@/modules/management/users/StaffPaymentsPage"));
const CustomersPage = lazy(() => import("@/modules/management/users/CustomersPage"));
const PayrollPage = lazy(() => import("@/modules/management/users/PayrollPage"));
const FactoryCompliancePage = lazy(() => import("@/modules/management/compliance/FactoryCompliancePage"));
const OperationalReportsPage = lazy(() => import("@/modules/management/reports/OperationalReportsPage"));

// =====================================================
// RAW MATERIAL CONSUMPTION MODULE
// =====================================================

const RawMaterialConsumptionPage = lazy(() => import("@/modules/management/rawMaterialConsumption/pages/RawMaterialConsumptionPage"));
const RawMaterialConsumptionDetailsPage = lazy(() => import("@/modules/management/rawMaterialConsumption/pages/RawMaterialConsumptionDetailsPage"));

// =====================================================
// PURCHASE ORDERS
// =====================================================

const PurchaseOrders = lazy(() => import("@/modules/management/purchaseOrder/pages/PurchaseOrders"));
const SupplierPaymentsPage = lazy(() => import("@/modules/management/purchaseOrder/pages/SupplierPaymentsPage"));
const ExpensesPage = lazy(() => import("@/modules/management/expenses/ExpensesPage"));
const GeneralActivityReportPage = lazy(() => import("@/modules/management/reports/GeneralActivityReportPage"));
const ProcurementReportPage = lazy(() => import("@/modules/management/reports/ProcurementReportPage"));
const SiteManagementPage = lazy(() => import("@/modules/management/sites/SiteManagementPage"));
const AccountingPage = lazy(() => import("@/modules/management/accounting/AccountingPage"));
const ChequeRegisterPage = lazy(() => import("@/modules/management/accounting/ChequeRegisterPage"));

// =====================================================
// CANA PAINTS
// =====================================================

const PaintsHome = lazy(() => import("@/modules/cana-paints/pages/PaintsHome"));
const Products = lazy(() => import("@/modules/cana-paints/pages/Products"));
const PaintingServices = lazy(() => import("@/modules/cana-paints/pages/PaintingServices"));
const RequestQuote = lazy(() => import("@/modules/cana-paints/quotations/RequestQuote"));
const EstimatedCostCalculator = lazy(() => import("@/modules/cana-paints/pages/EstimatedCostCalculator"));

// =====================================================
// CANA SERVICES
// =====================================================

const ServicesHome = lazy(() => import("@/modules/cana-services/pages/ServicesHome"));
const ScaffoldRental = lazy(() => import("@/modules/cana-services/pages/ScaffoldRental"));
const Transport = lazy(() => import("@/modules/cana-services/pages/Transport"));

// =====================================================
// ROUTER
// =====================================================

const router = createBrowserRouter([
  {
    path: "*",
    errorElement: <AppErrorPage />,
  },
  // =====================================================
  // PUBLIC WEBSITE
  // =====================================================

  {
    path: "/",
    element: <MainLayout />,
    errorElement: <AppErrorPage />,
    children: [
      // -------------------------------------------------
      // HOME
      // -------------------------------------------------

      {
        index: true,
        element: <Home />,
      },

      // -------------------------------------------------
      // CANA GROUP
      // -------------------------------------------------

      {
        path: "about",
        element: <About />,
      },

      {
        path: "team",
        element: <Team />,
      },

      {
        path: "projects",
        element: <Projects />,
      },

      {
        path: "contact",
        element: <Contact />,
      },

      // -------------------------------------------------
      // CANA PAINTS
      // -------------------------------------------------

      {
        path: "cana-paints",
        element: <PaintsHome />,
      },

      {
        path: "cana-paints/products",
        element: <Products />,
      },

      {
        path: "cana-paints/painting-services",
        element: <PaintingServices />,
      },

      {
        path: "cana-paints/request-quote",
        element: <RequestQuote />,
      },
      {
        path: "cana-paints/estimate-cost",
        element: <EstimatedCostCalculator />,
      },

      // -------------------------------------------------
      // CANA SERVICES
      // -------------------------------------------------

      {
        path: "cana-services",
        element: <ServicesHome />,
      },

      {
        path: "cana-services/scaffolds",
        element: <ScaffoldRental />,
      },

      {
        path: "cana-services/transport",
        element: <Transport />,
      },
    ],
  },

  // =====================================================
  // CUSTOMER DASHBOARD
  // =====================================================

  {
    element: <ProtectedRoutes />,
    errorElement: <AppErrorPage />,
    children: [
      {
        path: "/dashboard",
        element: <CustomerDashboardLayout />,
        children: [
          {
            index: true,
            element: <CustomerDashboard />,
          },
          {
            path: "quotations",
            element: <CustomerQuotationsPage />,
          },
          {
            path: "quotations/:id",
            element: <CustomerQuotationsPage />,
          },
          {
            path: "orders",
            element: <CustomerOrdersPage />,
          },
          {
            path: "orders/new",
            element: <CustomerOrderRequestPage />,
          },
          {
            path: "products",
            element: <Products />,
          },
          {
            path: "request-quote",
            element: <RequestQuote />,
          },
        ],
      },

  // =====================================================
  // CANA SERVICES WORKSPACE
  // =====================================================

      {
        element: <ServicesRoutes />,
        children: [
          {
            path: "/cana-services-workspace",
            element: <ServicesManagementLayout />,
            children: [
              { index: true, element: <ServicesDashboardPage dashboardOnly /> },
              { path: "clients", element: <ServiceCustomersPage /> },
              { path: "scaffolding", element: <ServicesDashboardPage /> },
              { path: "transport", element: <TransportOperationsPage /> },
              { path: "staff", element: <ServicesStaffPage /> },
              { path: "finance", element: <ServicesFinancePage /> },
              { path: "reports", element: <ServicesReportsPage /> },
            ],
          },
        ],
      },

  // =====================================================
  // CANAN MANAGEMENT DASHBOARD
  // =====================================================

      {
        element: <AdminRoutes />,
        children: [
          {
            path: "/management",
            element: <ManagementLayout />,
            children: [
      // =================================================
      // DASHBOARD
      // =================================================

      {
        index: true,
        element: <AdminDashboard />,
      },

      // =================================================
      // PRODUCTS
      // =================================================

      {
        path: "products",
        element: <ProductsPage />,
      },

      // =================================================
      // RAW MATERIALS
      // =================================================

      {
        path: "raw-materials",
        element: <RawMaterialsPage />,
      },

      {
        path: "raw-materials/lots",
        element: <RawMaterialLotsPage />,
      },
      {
        path: "supplier-materials",
        element: <SupplierMaterialOffersPage />,
      },

      // =================================================
      // PROCUREMENT
      // =================================================

      {
        path: "suppliers",
        element: <SuppliersPage />,
      },

      {
        path: "purchase-orders",
        element: <PurchaseOrders />,
      },
      {
        path: "supplier-payments",
        element: <SupplierPaymentsPage />,
      },
      { path: "expenses", element: <ExpensesPage /> },
      { path: "accounting", element: <AccountingPage /> },
      { path: "cheques", element: <ChequeRegisterPage /> },
      { path: "general-report", element: <GeneralActivityReportPage /> },
      { path: "procurement-report", element: <ProcurementReportPage /> },

      // =================================================
      // INVENTORY
      // =================================================

      {
        path: "inventory",
        element: <InventoryPage />,
      },

      {
        path: "inventory/stock",
        element: <InventoryLedgerPage view="movements" />,
      },

      {
        path: "inventory/finished-goods",
        element: <FinishedGoodsPage />,
      },

      {
        path: "inventory/receipts",
        element: <InventoryLedgerPage view="receipts" />,
      },

      {
        path: "inventory/reports",
        element: <InventoryLedgerPage view="reports" />,
      },

      // -------------------------------------------------
      // Future Inventory Pages
      // -------------------------------------------------
      //
      // These routes should be enabled when their pages
      // are created:
      //
      // "inventory/movements"
      // "inventory/receipts"
      // "inventory/issues"
      // "inventory/adjustments"
      // "inventory/reports"
      //
      // Do NOT point them to InventoryPage permanently.
      // Each one should have its own workflow.
      // -------------------------------------------------

      // =================================================
      // PRODUCTION
      // =================================================

      {
        path: "production",
        element: <ProductionWorkspacePage view="overview" />,
      },

      {
        path: "production/formulas",
        element: <FormulasPage />,
      },

      {
        path: "production/orders",
        element: <Navigate to="/management/production/batches" replace />,
      },

      {
        path: "production/batches",
        element: <ProductionBatchesPage />,
      },

      {
        path: "production/priorities",
        element: <Navigate to="/management/production/material-planning" replace />,
      },

      {
        path: "production/material-planning",
        element: <MaterialRequirementsPage />,
      },

      {
        path: "production/cost-register",
        element: <ProductionCostRegisterPage />,
      },

      // =================================================
      // RAW MATERIAL CONSUMPTION
      // =================================================

      {
        path: "production/consumption",
        element: <RawMaterialConsumptionPage />,
      },

      {
        path: "production/consumption/:id",
        element: <RawMaterialConsumptionDetailsPage />,
      },

      // =================================================
      // QUALITY CONTROL
      // =================================================

      {
        path: "production/quality",
        element: <ProductionWorkspacePage view="quality" />,
      },

      // =================================================
      // PRODUCTION HISTORY
      // =================================================

      {
        path: "production/history",
        element: <ProductionWorkspacePage view="history" />,
      },

      // =================================================
      // WASTE & REWORK
      // =================================================

      {
        path: "production/waste",
        element: <ProductionWorkspacePage view="waste" />,
      },

      // =================================================
      // SALES
      // =================================================

      {
        path: "quotations",
        element: <QuotationsPage />,
      },

      {
        path: "sales",
        element: <SalesWorkspacePage />,
      },

      {
        path: "sales/orders",
        element: <SalesOrdersPage view="orders" />,
      },

      {
        path: "sales/fulfilment",
        element: <SalesOrdersPage view="fulfilment" />,
      },

      {
        path: "sales/proforma",
        element: <ProformaBuilderPage />,
      },

      {
        path: "billing",
        element: <BillingPage />,
      },

      // =================================================
      // CUSTOMERS
      // =================================================

      {
        path: "customers",
        element: <CustomersPage />,
      },
      { path: "sites", element: <SiteManagementPage /> },

      // =================================================
      // STAFF MANAGEMENT
      // =================================================

      {
        path: "staff",
        element: <UsersPage />,
      },
      {
        path: "profile",
        element: <ProfileSettingsPage />,
      },
      { path: "staff-payments", element: <StaffPaymentsPage /> },
      { path: "payroll", element: <PayrollPage /> },

      // =================================================
      // FACTORY COMPLIANCE, SAFETY & SETTINGS
      // =================================================
      { path: "compliance", element: <FactoryCompliancePage view="overview" /> },
      { path: "compliance/equipment", element: <FactoryCompliancePage view="equipment" /> },
      { path: "compliance/cleaning", element: <FactoryCompliancePage view="cleaning" /> },
      { path: "compliance/maintenance", element: <FactoryCompliancePage view="maintenance" /> },
      { path: "compliance/safety", element: <FactoryCompliancePage view="safety" /> },

      // =================================================
      // REPORTS
      // =================================================

      {
        path: "reports",
        element: <OperationalReportsPage />,
      },

      // =================================================
      // SETTINGS
      // =================================================

      {
        path: "settings",
        element: <SettingsHubPage />,
      },
            ],
          },
        ],
      },
    ],
  },

  // =====================================================
  // 404
  // =====================================================

  {
    path: "*",
    element: <NotFound />,
  },
]);

export default router;
