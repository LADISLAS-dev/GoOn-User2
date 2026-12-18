// navigation/AppNavigator.js
import React, { useCallback, useRef } from "react";
import { useEffect, useState } from "react";
import { NavigationContainer, getFocusedRouteNameFromRoute, getStateFromPath, useFocusEffect } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { ActivityIndicator, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api, { getCompanyById, getCompanyModules, getMyCompany, getMyProAccess } from '../services/api';

import { useUser }       from "../context/UserContext";
import { navigationRef, flushPendingNavigationActions } from "./navigationRef";
import CustomTabBar      from "../navigation/MainTabs/CustomTabBar";
import ProCustomTabBar   from "../navigation/MainTabs/ProCustomTabBar";
import ProBackButton     from '../components/ProBackButton';

import LoginScreen              from "../screens/LoginScreen";
import OnboardingScreen         from "../screens/OnboardingScreen";
import RegisterScreen           from "../screens/RegisterScreen";
import HomeScreen               from "../screens/HomeScreen";
import ProHomeScreen            from "../screens/ProHomeScreen";
import ProLoginScreen           from "../screens/ProLoginScreen";
import ProOnboardingScreen      from "../screens/ProOnboardingScreen";
import ProRegisterScreen        from "../screens/ProRegisterScreen";
import CategoryCompaniesScreen  from "../screens/CategoryCompaniesScreen";
import BusinessDiscoveryScreen from "../screens/BusinessDiscoveryScreen";
import ProCategoryCompaniesScreen from "../screens/ProCategoryCompaniesScreen";
import CreateCompanyScreen      from "../screens/CreateCompanyScreen";
import ProCreateCompanyScreen   from "../screens/ProCreateCompanyScreen";
import MyCompanyScreen          from "../screens/MyCompanyScreen";
import ProMyCompanyScreen       from "../screens/ProMyCompanyScreen";
import CompanyDetailScreen      from "../screens/CompanyDetailScreen";
import ProCompanyDetailScreen   from "../screens/ProCompanyDetailScreen";
import ProRestaurantDashboardScreen from "../screens/ProRestaurantDashboardScreen";
import ProBeautyDashboardScreen from "../screens/ProBeautyDashboardScreen";
import ProBusinessDashboardScreen from "../screens/ProBusinessDashboardScreen";
import ServiceDetailScreen      from "../screens/ServiceDetailScreen";
import ProServiceDetailScreen   from "../screens/ProServiceDetailScreen";
import CreateAppointmentScreen  from "../screens/CreateAppointmentScreen";
import ProCreateAppointmentScreen from "../screens/ProCreateAppointmentScreen";
import AppointmentDetailsScreen from "../screens/AppointmentDetailsScreen";
import ProAppointmentDetailsScreen from "../screens/ProAppointmentDetailsScreen";

import BookingScreen  from "../screens/BookingScreen";
import ProBookingScreen from "../screens/ProBookingScreen";
import MessagesScreen from "../screens/ChatScreen";
import ProMessagesScreen from "../screens/ProChatScreen";
import AboutScreen     from "../screens/AboutScreen";
import ProAboutScreen  from "../screens/ProAboutScreen";
import ProfileScreen   from "../screens/ProfileScreen";
import ProProfileScreen from "../screens/ProProfileScreen";
import PaymentMethodsScreen from "../screens/PaymentMethodsScreen";
import ProPaymentSettingsScreen from "../screens/ProPaymentSettingsScreen";
import ProBookingSettingsScreen from "../screens/ProBookingSettingsScreen";
import MyOrdersScreen           from "../screens/MyOrdersScreen";
import MyAgendaScreen           from "../screens/MyAgendaScreen";
import MyAIAssistantScreen     from "../screens/MyAIAssistantScreen";
import GoOnRewardsScreen from "../screens/GoOnRewardsScreen";
import GoOnRewardDetailScreen from "../screens/GoOnRewardDetailScreen";
import GoOnRewardsNotificationsScreen from "../screens/GoOnRewardsNotificationsScreen";
import GoOnRewardsClaimsScreen from "../screens/GoOnRewardsClaimsScreen";
import GoOnPremiumScreen from "../screens/GoOnPremiumScreen";
import SettingsScreen  from "../screens/SettingsScreen";
import ProSettingsScreen from "../screens/ProSettingsScreen";
import NotificationLabsScreen from "../screens/NotificationLabsScreen";
import BusinessLocationScreen from "../screens/BusinessLocationScreen";
import ProNotificationLabsScreen from "../screens/ProNotificationLabsScreen";
import NotificationsScreen from "../screens/NotificationsScreen";
import NotificationDetailScreen from "../screens/NotificationDetailScreen";
import PromotionDetailScreen from "../screens/PromotionDetailScreen";
import BusinessEventDetailScreen from "../screens/BusinessEventDetailScreen";
import GlobalSearchScreen from "../screens/GlobalSearchScreen";
import AnalyticsDashboardScreen from "../screens/AnalyticsDashboardScreen";
import ProAnalyticsDashboardScreen from "../screens/ProAnalyticsDashboardScreen";
import ProBusinessModulesScreen from "../screens/ProBusinessModulesScreen";
import ProCustomersScreen from "../screens/ProCustomersScreen";
import ProTeamScreen from "../screens/ProTeamScreen";
import ProAuditLogsScreen from "../screens/ProAuditLogsScreen";
import ProBusinessTimelineScreen from "../screens/ProBusinessTimelineScreen";
import ProAdminCatalogScreen from "../screens/ProAdminCatalogScreen";
import ProAcceptTeamInvitationScreen from "../screens/ProAcceptTeamInvitationScreen";
import ProInventoryScreen from "../screens/ProInventoryScreen";
import ProProcurementScreen from "../screens/ProProcurementScreen";
import ProInvoicesScreen from "../screens/ProInvoicesScreen";
import ProSalesOrdersScreen from "../screens/ProSalesOrdersScreen";
import ProPromotionsScreen from "../screens/ProPromotionsScreen";
import ProBusinessEventsScreen from "../screens/ProBusinessEventsScreen";
import ProLoyaltyScreen from "../screens/ProLoyaltyScreen";
import ProMarketplaceListingsScreen from "../screens/ProMarketplaceListingsScreen";
import MarketplaceBrowseScreen from "../screens/MarketplaceBrowseScreen";
import ProTasksScreen from "../screens/ProTasksScreen";
import ProWorkflowsScreen from "../screens/ProWorkflowsScreen";
import ProDocumentsScreen from "../screens/ProDocumentsScreen";
import ProAIContentDraftScreen from "../screens/ProAIContentDraftScreen";
import ProAIStudioScreen from "../screens/ProAIStudioScreen";
import ForYouScreen from "../screens/ForYouScreen";
import GrowthOnboardingScreen from "../screens/GrowthOnboardingScreen";
import EnterpriseScreen from "../screens/EnterpriseScreen";
import HelpCenterScreen from "../screens/HelpCenterScreen";
import ReferralScreen from "../screens/ReferralScreen";
import VideoCallScreen from "../screens/VideoCallScreen";
import ProVideoCallScreen from "../screens/ProVideoCallScreen";
import CallingScreen from "../screens/CallingScreen";
import IncomingCallScreen from "../screens/IncomingCallScreen";
import ProSubscriptionPlanScreen from "../screens/ProSubscriptionPlanScreen";
import SupportCenterScreen from "../screens/SupportCenterScreen";
import SupportAdminScreen from "../screens/SupportAdminScreen";
import MeetingSummaryScreen from "../screens/MeetingSummaryScreen";
import MeetingActionsScreen from "../screens/MeetingActionsScreen";
import MeetingDecisionsScreen from "../screens/MeetingDecisionsScreen";
import MeetingCoachScreen from "../screens/MeetingCoachScreen";
import MeetingAnalyticsScreen from "../screens/MeetingAnalyticsScreen";
import MeetingMemoryScreen from "../screens/MeetingMemoryScreen";
import MeetingTimelineScreen from "../screens/MeetingTimelineScreen";
import MeetingFollowUpScreen from "../screens/MeetingFollowUpScreen";
import AIHomeScreen from "../screens/AIHomeScreen";
import TodayBriefScreen from "../screens/TodayBriefScreen";
import MeetingAssistantScreen from "../screens/MeetingAssistantScreen";
import BusinessBrainScreen from "../screens/BusinessBrainScreen";
import AISearchScreen from "../screens/AISearchScreen";
import AITasksScreen from "../screens/AITasksScreen";
import AIFollowUpScreen from "../screens/AIFollowUpScreen";
import AINotificationsScreen from "../screens/AINotificationsScreen";
import AIMemoryScreen from "../screens/AIMemoryScreen";
import ExecutiveDashboardScreen from "../screens/ExecutiveDashboardScreen";
import PendingActionsScreen from "../screens/PendingActionsScreen";
import ApprovalCenterScreen from "../screens/ApprovalCenterScreen";
import ActionHistoryScreen from "../screens/ActionHistoryScreen";
import AutomationRulesScreen from "../screens/AutomationRulesScreen";
import WorkflowBuilderScreen from "../screens/WorkflowBuilderScreen";
import CommunicationDraftsScreen from "../screens/CommunicationDraftsScreen";
import AIBusinessBrainScreen from "../screens/AIBusinessBrainScreen";
import EnterpriseSearchScreen from "../screens/EnterpriseSearchScreen";
import ExecutiveCopilotScreen from "../screens/ExecutiveCopilotScreen";
import MemoryGraphScreen from "../screens/MemoryGraphScreen";
import AIAnalyticsScreen from "../screens/AIAnalyticsScreen";
import WorkflowAutomationScreen from "../screens/WorkflowAutomationScreen";

// ─── Navigators ───────────────────────────────────────────────────────────────
const RootStack    = createNativeStackNavigator();
const Tab          = createBottomTabNavigator();
const CompanyStack = createNativeStackNavigator(); // Stack interne au Tab
const APP_MODE_STORAGE_KEY = '@goon:app-mode';
const PROTECTED_PRO_ROUTE_NAMES = new Set([
  'ProHome',
  'ProWorkspace',
  'BusinessTimeline',
  'BusinessModules',
  'SuperAdminCatalog',
  'JobApplications',
  'MeetingSummary',
  'MeetingActions',
  'MeetingDecisions',
  'MeetingCoach',
  'MeetingAnalytics',
  'MeetingMemory',
  'MeetingTimeline',
  'MeetingFollowUp',
  'AIHome',
  'TodayBrief',
  'MeetingAssistant',
  'BusinessBrain',
  'AISearch',
  'AITasks',
  'AIFollowUp',
  'AINotifications',
  'AIMemory',
  'ExecutiveDashboard',
  'PendingActions',
  'ApprovalCenter',
  'ActionHistory',
  'AutomationRules',
  'WorkflowBuilder',
  'CommunicationDrafts',
  'AIBusinessBrain',
  'EnterpriseSearch',
  'ExecutiveCopilot',
  'MemoryGraph',
  'AIAnalytics',
  'WorkflowAutomation',
]);

function ProAccessPending() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F6F5F7' }}>
      <ActivityIndicator color="#8B2FC9" />
    </View>
  );
}

const linking = {
  prefixes: ['goon://', 'com.ladislasbibang.goon://'],
  config: {
    screens: {
      MainTabs: {
        screens: {
          CompanyHome: {
            screens: {
              CompanyOverview: 'business/:companyId',
              AppointmentDetails: 'appointment/:id',
            },
          },
          Messages: 'messages',
        },
      },
      AllCompanies: 'businesses',
      MyOrders: 'orders',
      Notifications: 'notifications',
      NotificationDetail: 'notification/:notificationId',
      SupportCenter: 'support/:ticketId?',
      HelpCenter: 'help',
      Referral: 'invite/:code?',
      GrowthOnboarding: 'personalize',
      SupportAdmin: 'support-admin',
      PromotionDetail: 'promotion/:promotionId',
      BusinessEventDetail: 'event/:eventId',
    },
  },
  getStateFromPath(path, options) {
    let url;
    try {
      url = new URL(path, 'https://goon.invalid');
    } catch (_) {
      return getStateFromPath(path, options);
    }
    const pathSegments = url.pathname.split('/').filter(Boolean);
    const segments = url.hostname && url.hostname !== 'goon.invalid'
      ? [url.hostname, ...pathSegments]
      : pathSegments;
    if (segments[0] === 'promotion' && segments[1]) {
      const promotionId = decodeURIComponent(segments[1]);
      if (!/^[a-f\d]{24}$/i.test(promotionId)) return undefined;
      return { index: 0, routes: [{ name: 'PromotionDetail', params: { promotionId } }] };
    }
    if (segments[0] === 'event' && segments[1]) {
      const eventId = decodeURIComponent(segments[1]);
      const businessId = String(url.searchParams.get('businessId') || '');
      if (!/^[a-f\d]{24}$/i.test(eventId) || !/^[a-f\d]{24}$/i.test(businessId)) return undefined;
      return {
        index: 0,
        routes: [{
          name: 'BusinessEventDetail',
          params: { eventId, targetId: eventId, businessId },
        }],
      };
    }
    const targetType = segments[0] === 'product' ? 'PRODUCT' : '';
    if (targetType && segments[1]) {
      const targetId = decodeURIComponent(segments[1]);
      const businessId = String(url.searchParams.get('businessId') || '');
      if (!/^[a-f\d]{24}$/i.test(targetId) || !/^[a-f\d]{24}$/i.test(businessId)) return undefined;
      return {
        index: 0,
        routes: [{
          name: 'MainTabs',
          params: { companyId: businessId },
          state: {
            index: 0,
            routes: [{
              name: 'CompanyHome',
              params: { companyId: businessId },
              state: {
                index: 0,
                routes: [{ name: 'CompanyOverview', params: { companyId: businessId, targetType, targetId } }],
              },
            }],
          },
        }],
      };
    }
    if (segments[0] === 'order' && segments[1]) {
      const orderId = decodeURIComponent(segments[1]);
      if (!/^[a-f\d]{24}$/i.test(orderId)) return undefined;
      return { index: 0, routes: [{ name: 'MyOrders', params: { orderId } }] };
    }
    if (segments[0] === 'conversation' && segments[1]) {
      const selectedUserId = decodeURIComponent(segments[1]);
      const businessId = String(url.searchParams.get('businessId') || '');
      if (!/^[a-f\d]{24}$/i.test(selectedUserId)) return undefined;
      return {
        index: 0,
        routes: [{
          name: 'MainTabs',
          params: businessId ? { companyId: businessId } : undefined,
          state: { index: 0, routes: [{ name: 'Messages', params: { selectedUserId, ...(businessId ? { companyId: businessId } : {}) } }] },
        }],
      };
    }
    return getStateFromPath(path, options);
  },
};

/**
 * Stack imbriqué dans l'onglet principal de l'enterprise.
 * Tous les écrans ici affichent la tab bar.
 */
function CompanyTabStack({ route }) {
  const { companyId, currentUserId, onboardingFlow, justCreatedCompany } = route.params || {};

  return (
    <CompanyStack.Navigator screenOptions={{ headerShown: false }}>
      <CompanyStack.Screen
        name="CompanyOverview"
        component={CompanyDetailScreen}
        initialParams={{ companyId, currentUserId, onboardingFlow, justCreatedCompany }}
      />
      <CompanyStack.Screen name="ServiceDetail" component={ServiceDetailScreen} />
      <CompanyStack.Screen name="CreateAppointment" component={CreateAppointmentScreen} />
      <CompanyStack.Screen name="AppointmentDetails" component={AppointmentDetailsScreen} />
    </CompanyStack.Navigator>
  );
}

/**
 * Public business profile, reachable from a notification in both modes.
 * The Pro tab shows the merchant's own company, so it cannot open another business.
 */
function PublicBusinessStack() {
  return (
    <CompanyStack.Navigator screenOptions={{ headerShown: false }}>
      <CompanyStack.Screen name="PublicBusinessOverview" component={CompanyDetailScreen} />
      <CompanyStack.Screen name="ServiceDetail" component={ServiceDetailScreen} />
      <CompanyStack.Screen name="CreateAppointment" component={CreateAppointmentScreen} />
      <CompanyStack.Screen name="AppointmentDetails" component={AppointmentDetailsScreen} />
    </CompanyStack.Navigator>
  );
}

/**
 * Tab navigator — tab bar visible sur tous ses enfants.
 *
 * companyId est reçu via route.params (passé depuis MainTabs lors du navigate)
 * et redistribué en props à chacun des 4 onglets, pour que Booking/Messages/About
 * sachent de quelle entreprise il s'agit, même si on switch d'onglet.
 */
function MainTabs({ route }) {
  const navParams =
    route?.params?.params?.params ??
    route?.params?.params ??
    route?.params;

  const { companyId, currentUserId, onboardingFlow, justCreatedCompany } = navParams || {};

  return (
    <Tab.Navigator
      tabBar={(props) => (
        <CustomTabBar
          {...props}
          defaultCompanyId={companyId}
          defaultCurrentUserId={currentUserId}
        />
      )}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen
        name="CompanyHome"
        options={({ route }) => {
          const nestedRoute = getFocusedRouteNameFromRoute(route) ?? "CompanyOverview";
          const hideTabBarRoutes = ['ServiceDetail', 'CreateAppointment', 'AppointmentDetails', 'CompanyPaymentSettings', 'ProBookingSettings'];
          return {
            tabBarLabel: "Home",
            tabBarStyle: hideTabBarRoutes.includes(nestedRoute) ? { display: "none" } : undefined,
          };
        }}
      >
        {(props) => (
          <CompanyTabStack
            {...props}
            route={{
              ...props.route,
              params: {
                ...(props.route?.params || {}),
                companyId,
                currentUserId,
                onboardingFlow,
                justCreatedCompany,
              },
            }}
          />
        )}
      </Tab.Screen>

      <Tab.Screen name="Booking">
        {(props) => (
          <BookingScreen
            {...props}
            companyId={companyId}
            currentUserId={currentUserId}
          />
        )}
      </Tab.Screen>

      <Tab.Screen
        name="Messages"
        options={({ route }) => ({
          tabBarStyle: route?.params?.hideTabBar ? { display: "none" } : undefined,
        })}
      >
        {(props) => (
          <MessagesScreen
            {...props}
            companyId={companyId}
            currentUserId={currentUserId}
          />
        )}
      </Tab.Screen>

      <Tab.Screen name="About">
        {(props) => (
          <AboutScreen
            {...props}
            companyId={companyId}
            currentUserId={currentUserId}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

function ProCompanyTabStack({ route, moduleConfigs, isRestaurantCompany, isBeautyCompany }) {
  const { companyId, currentUserId, onboardingFlow, justCreatedCompany } = route.params || {};
  if (isRestaurantCompany === null) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0D0B12' }}>
        <ActivityIndicator color="#C4B5FD" />
      </View>
    );
  }

  return (
    <CompanyStack.Navigator
      key={`${companyId || 'company'}-${isRestaurantCompany ? 'restaurant' : isBeautyCompany ? 'beauty' : 'business'}`}
      initialRouteName={isRestaurantCompany ? 'RestaurantDashboard' : isBeautyCompany ? 'BeautyDashboard' : 'BusinessDashboard'}
      screenOptions={({ route, navigation }) => {
        const titleByRoute = {
          Analytics: 'Dashboard', Booking: 'Bookings', Messages: 'Messages', Customers: 'Customers', Team: 'Team', AuditLogs: 'Activity',
          Inventory: 'Products & stock', Procurement: 'Purchasing', Invoices: 'Invoices', SalesOrders: 'Sales orders', Promotions: 'Promotions',
          Loyalty: 'Loyalty', MarketplaceListings: 'Marketplace', Tasks: 'Tasks', Workflows: 'Workflows', Documents: 'Documents', About: 'About',
          BusinessEvents: 'Events',
        };
        // The three dashboards use the dark GoOn background; their header takes the same color.
        const isDarkDashboard = ['BusinessDashboard', 'RestaurantDashboard', 'BeautyDashboard'].includes(route.name);
        return {
          // These screens draw their own top bar: a native header would duplicate it.
          headerShown: ![
            'CompanyHome',
            'CompanyOverview',
            'CompanyPaymentSettings',
            'ProBookingSettings',
            'AIContentDraft',
            'AIStudio',
            'AppointmentDetails',
            'CreateAppointment',
            'ServiceDetail',
          ].includes(route.name),
          headerTitle: titleByRoute[route.name] || route.name,
          headerTitleAlign: 'left',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: isDarkDashboard ? '#100D13' : '#F7F5F1' },
          headerTitleStyle: { color: isDarkDashboard ? '#F6F2FA' : '#17161D', fontSize: 19, fontWeight: '800' },
          headerLeft: () => route.name !== 'CompanyHome'
            ? (
              <ProBackButton
                navigation={navigation}
                label="Back"
                color={isDarkDashboard ? '#F6F2FA' : '#202823'}
                style={isDarkDashboard ? { backgroundColor: '#19151D', borderColor: '#30283B' } : undefined}
              />
            )
            : null,
        };
      }}
    >
      <CompanyStack.Screen
        name="CompanyOverview"
        component={ProCompanyDetailScreen}
        initialParams={{ companyId, currentUserId, onboardingFlow, justCreatedCompany }}
      />
      <CompanyStack.Screen name="AIContentDraft" component={ProAIContentDraftScreen} initialParams={{ companyId }} />
      <CompanyStack.Screen name="AIStudio" component={ProAIStudioScreen} initialParams={{ companyId }} />
      <CompanyStack.Screen name="RestaurantDashboard">
        {(props) => (
          <ProRestaurantDashboardScreen
            {...props}
            companyId={companyId}
            onboardingFlow={onboardingFlow}
            moduleConfigs={moduleConfigs}
          />
        )}
      </CompanyStack.Screen>
      <CompanyStack.Screen name="BeautyDashboard">
        {(props) => (
          <ProBeautyDashboardScreen
            {...props}
            companyId={companyId}
            moduleConfigs={moduleConfigs}
          />
        )}
      </CompanyStack.Screen>
      <CompanyStack.Screen name="BusinessDashboard">
        {(props) => (
          <ProBusinessDashboardScreen
            {...props}
            companyId={companyId}
            moduleConfigs={moduleConfigs}
          />
        )}
      </CompanyStack.Screen>
      <CompanyStack.Screen
        name="CompanyPaymentSettings"
        component={ProPaymentSettingsScreen}
        initialParams={{ companyId }}
      />
      <CompanyStack.Screen
        name="ProBookingSettings"
        component={ProBookingSettingsScreen}
        initialParams={{ companyId }}
      />
      <CompanyStack.Screen name="ServiceDetail" component={ProServiceDetailScreen} />
      <CompanyStack.Screen name="CreateAppointment" component={ProCreateAppointmentScreen} />
      <CompanyStack.Screen name="AppointmentDetails" component={ProAppointmentDetailsScreen} />
    </CompanyStack.Navigator>
  );
}

function ProMainTabs({ route }) {
  const navParams =
    route?.params?.params?.params ??
    route?.params?.params ??
    route?.params;

  const { companyId: navCompanyId, currentUserId, onboardingFlow, justCreatedCompany } = navParams || {};
  // An order notification carries the business of that order: open its Pro space, not the default one.
  const notificationCompanyId = String(navParams?.focusCompanyId || '').trim();
  const requestedCompanyId = String(navCompanyId || notificationCompanyId || '').trim();
  const [fallbackCompanyId, setFallbackCompanyId] = useState('');
  // The tab params can arrive empty (deep link, push, resume). Load the active business then.
  const companyId = requestedCompanyId || fallbackCompanyId;
  const [moduleConfigs, setModuleConfigs] = useState(null);
  const [isRestaurantCompany, setIsRestaurantCompany] = useState(null);
  const [isBeautyCompany, setIsBeautyCompany] = useState(null);
  const [isRetailCompany, setIsRetailCompany] = useState(null);

  useEffect(() => {
    if (requestedCompanyId) return undefined;
    let active = true;
    (async () => {
      try {
        const access = await getMyProAccess();
        if (access?.companyId) {
          if (active) setFallbackCompanyId(String(access.companyId));
          return;
        }
        // Account-level Pro plans have no company on the access object: read the business itself.
        const company = await getMyCompany();
        const id = String(company?._id || company?.id || '').trim();
        if (active && id) setFallbackCompanyId(id);
      } catch (_) {
        // Keep the empty id: the screen shows its own message.
      }
    })();
    return () => { active = false; };
  }, [requestedCompanyId]);

  useFocusEffect(useCallback(() => {
    let isCurrent = true;
    // Keep the current tab list while the modules load: an empty list closes the open tab.
    if (!companyId) {
      setModuleConfigs(null);
      setIsRestaurantCompany(false);
      setIsBeautyCompany(false);
      setIsRetailCompany(false);
      return () => {
        isCurrent = false;
      };
    }

    getCompanyModules(companyId)
      .then((modules) => {
        if (isCurrent) setModuleConfigs(modules);
      })
      .catch((error) => {
        // Keep the previous list: emptying it would close the tab the user is on.
        console.warn('Unable to load company modules:', error?.message || error);
      });

    getCompanyById(companyId)
      .then((company) => {
        const categoryIds = [
          ...(Array.isArray(company?.categoryIds) ? company.categoryIds : []),
          company?.categoryId,
          company?.businessTypeId,
        ].map((id) => String(id || '').trim());
        if (isCurrent) {
          setIsRestaurantCompany(categoryIds.includes('2'));
          setIsBeautyCompany(categoryIds.includes('3'));
          setIsRetailCompany(categoryIds.some((id) => ['12', '13', '15', '25', '36'].includes(id)));
        }
      })
      .catch(() => {
        if (isCurrent) {
          setIsRestaurantCompany(false);
          setIsBeautyCompany(false);
          setIsRetailCompany(false);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [companyId]));

  const hasModule = (key) =>
    !Array.isArray(moduleConfigs) || moduleConfigs.some(
      (module) => module.key === key && module.enabled !== false
    );

  return (
    <Tab.Navigator
      tabBar={(props) => (
        <ProCustomTabBar
          {...props}
          defaultCompanyId={companyId}
          defaultCurrentUserId={currentUserId}
          moduleConfigs={moduleConfigs}
          isRestaurantCompany={isRestaurantCompany}
          isBeautyCompany={isBeautyCompany}
        />
      )}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen
        name="CompanyHome"
        options={({ route }) => {
          const nestedRoute = getFocusedRouteNameFromRoute(route) ?? "CompanyOverview";
          const hideTabBarRoutes = ['ServiceDetail', 'CreateAppointment', 'AppointmentDetails', 'CompanyPaymentSettings', 'ProBookingSettings'];
          return {
            tabBarLabel: "Home",
            tabBarStyle: hideTabBarRoutes.includes(nestedRoute) ? { display: "none" } : undefined,
          };
        }}
      >
        {(props) => (
          <ProCompanyTabStack
            {...props}
            moduleConfigs={moduleConfigs}
            isRestaurantCompany={isRestaurantCompany}
            isBeautyCompany={isBeautyCompany}
            route={{
              ...props.route,
              params: {
                ...(props.route?.params || {}),
                companyId,
                currentUserId,
                onboardingFlow,
                justCreatedCompany,
              },
            }}
          />
        )}
      </Tab.Screen>

      <Tab.Screen name="BusinessEvents">
        {(props) => <ProBusinessEventsScreen {...props} companyId={companyId} />}
      </Tab.Screen>

      {hasModule('appointments') && (
        <Tab.Screen name="Booking">
          {(props) => (
            <ProBookingScreen
              {...props}
              companyId={companyId}
              currentUserId={currentUserId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('messages') && (
        <Tab.Screen
          name="Messages"
          options={({ route }) => ({
            tabBarStyle: route?.params?.hideTabBar ? { display: "none" } : undefined,
          })}
        >
          {(props) => (
            <ProMessagesScreen
              {...props}
              companyId={companyId}
              currentUserId={currentUserId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('analytics') && (
        <Tab.Screen name="Analytics">
          {(props) => (
            <ProAnalyticsDashboardScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('customers') && (
        <Tab.Screen name="Customers">
          {(props) => (
            <ProCustomersScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('team') && (
        <Tab.Screen name="Team">
          {(props) => (
            <ProTeamScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('audit_logs') && (
        <Tab.Screen name="AuditLogs">
          {(props) => (
            <ProAuditLogsScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('inventory') && (
        <Tab.Screen name="Inventory">
          {(props) => (
            <ProInventoryScreen
              {...props}
              companyId={companyId}
              restaurantMode={isRestaurantCompany}
              retailMode={isRetailCompany}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('procurement') && (
        <Tab.Screen name="Procurement">
          {(props) => (
            <ProProcurementScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('invoices') && (
        <Tab.Screen name="Invoices">
          {(props) => (
            <ProInvoicesScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('sales_orders') && (
        <Tab.Screen name="SalesOrders">
          {(props) => (
            <ProSalesOrdersScreen
              {...props}
              companyId={companyId}
              invoicesEnabled={hasModule('invoices')}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('promotions') && (
        <Tab.Screen name="Promotions">
          {(props) => <ProPromotionsScreen {...props} companyId={companyId} />}
        </Tab.Screen>
      )}

      {hasModule('loyalty') && (
        <Tab.Screen name="Loyalty">
          {(props) => <ProLoyaltyScreen {...props} companyId={companyId} isRestaurantCompany={isRestaurantCompany} isRetailCompany={isRetailCompany} isBeautyCompany={isBeautyCompany} />}
        </Tab.Screen>
      )}

      {hasModule('marketplace_listings') && (
        <Tab.Screen name="MarketplaceListings">
          {(props) => (
            <ProMarketplaceListingsScreen
              {...props}
              companyId={companyId}
            />
          )}
        </Tab.Screen>
      )}

      {hasModule('tasks') && (
        <Tab.Screen name="Tasks">
          {(props) => <ProTasksScreen {...props} companyId={companyId} />}
        </Tab.Screen>
      )}

      {hasModule('workflows') && (
        <Tab.Screen name="Workflows">
          {(props) => <ProWorkflowsScreen {...props} companyId={companyId} />}
        </Tab.Screen>
      )}

      {hasModule('documents') && (
        <Tab.Screen name="Documents">
          {(props) => <ProDocumentsScreen {...props} companyId={companyId} />}
        </Tab.Screen>
      )}

      <Tab.Screen name="About">
        {(props) => (
          <ProAboutScreen
            {...props}
            companyId={companyId}
            currentUserId={currentUserId}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

/**
 * Stack racine.
 *
 * Home et CategoryCompanies sont ICI → pas de tab bar.
 * Pour ouvrir CompanyDetail (avec tab bar), navigue vers "MainTabs"
 * en passant companyId dans les params (voir CategoryCompaniesScreen).
 */
export default function AppNavigator() {
  const { isAuthenticated, isGuest, isLoading } = useUser();
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(false);
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  const [appMode, setAppMode] = useState('user');
  const [appModeLoaded, setAppModeLoaded] = useState(false);
  const [proEntryRoute, setProEntryRoute] = useState('UserHome');
  const [proCompanyId, setProCompanyId] = useState('');
  const [proAccessValidated, setProAccessValidated] = useState(false);
  const proAccessCheckInFlightRef = useRef(false);

  useEffect(() => {
    const loadOnboardingState = async () => {
      try {
        const seen = await AsyncStorage.getItem('has_seen_onboarding');
        setHasSeenOnboarding(seen === '1');
      } catch (_) {
        setHasSeenOnboarding(false);
      } finally {
        setOnboardingLoaded(true);
      }
    };
    loadOnboardingState();
  }, []);

  useEffect(() => {
    // Wait for the saved session: an early run would erase the saved Pro mode.
    if (isLoading) return;

    const loadAppMode = async () => {
      try {
        const storedMode = await AsyncStorage.getItem(APP_MODE_STORAGE_KEY);
        if (!isAuthenticated) {
          setAppMode('user');
          setProAccessValidated(false);
          setProEntryRoute('UserHome');
          setProCompanyId('');
          // Keep the saved mode: the user finds Pro again after the next sign-in.
          return;
        }

        const proAccess = await getMyProAccess();
        setProCompanyId(proAccess.companyId);
        if (proAccess.hasActiveSubscription) {
          const resumeProMode = storedMode === 'pro';
          setAppMode(resumeProMode ? 'pro' : 'user');
          setProAccessValidated(resumeProMode);
          setProEntryRoute(resumeProMode ? 'ProHome' : 'UserHome');
          if (resumeProMode) AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'pro').catch(() => {});
        } else {
          setAppMode('user');
          setProAccessValidated(false);
          // Home first: the subscription page opens only when the user asks for Pro.
          setProEntryRoute('UserHome');
          AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'user').catch(() => {});
        }

        const currentRouteName = navigationRef.isReady()
          ? navigationRef.getCurrentRoute()?.name
          : null;
        if (['Login', 'Register', 'ProLogin', 'ProRegister'].includes(currentRouteName)) {
          const destination = proAccess.hasActiveSubscription && storedMode === 'pro' ? 'ProHome' : 'UserHome';
          navigationRef.resetRoot({
            index: 0,
            routes: [{ name: destination }],
          });
        }
      } catch (_) {
        setAppMode('user');
        setProAccessValidated(false);
        setProEntryRoute('UserHome');
        setProCompanyId('');
        AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'user').catch(() => {});
      } finally {
        setAppModeLoaded(true);
      }
    };

    loadAppMode();
  }, [isAuthenticated, isLoading]);

  if (isLoading || !onboardingLoaded || !appModeLoaded) return null;

  const isProMode = appMode === 'pro';
  const HomeScreenComponent = isProMode ? ProHomeScreen : HomeScreen;
  const OnboardingComponent = isProMode ? ProOnboardingScreen : OnboardingScreen;
  const LoginComponent = isProMode ? ProLoginScreen : LoginScreen;
  const RegisterComponent = isProMode ? ProRegisterScreen : RegisterScreen;
  const CategoryCompaniesComponent = isProMode ? ProCategoryCompaniesScreen : CategoryCompaniesScreen;
  const CreateCompanyComponent = isProMode ? ProCreateCompanyScreen : CreateCompanyScreen;
  const MyCompanyComponent = isProMode ? ProMyCompanyScreen : MyCompanyScreen;
  const ProfileComponent = isProMode ? ProProfileScreen : ProfileScreen;
  const SettingsComponent = isProMode ? ProSettingsScreen : SettingsScreen;
  const NotificationLabsComponent = isProMode ? ProNotificationLabsScreen : NotificationLabsScreen;
  const AnalyticsDashboardComponent = isProMode ? ProAnalyticsDashboardScreen : AnalyticsDashboardScreen;
  const VideoCallComponent = isProMode ? ProVideoCallScreen : VideoCallScreen;
  const MainTabsComponent = isProMode ? ProMainTabs : MainTabs;

  const handleNavigationStateChange = () => {
    const currentRouteName = navigationRef.getCurrentRoute()?.name;
    if (currentRouteName === 'UserHome') {
      if (appMode !== 'user' || proAccessValidated) {
        setAppMode('user');
        setProAccessValidated(false);
        AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'user').catch(() => {});
      }
      return;
    }

    if (!PROTECTED_PRO_ROUTE_NAMES.has(currentRouteName)) return;
    if (appMode === 'pro' && proAccessValidated) return;
    if (proAccessCheckInFlightRef.current) return;

    proAccessCheckInFlightRef.current = true;
    getMyProAccess()
      .then(({ companyId, hasActiveSubscription }) => {
        if (!PROTECTED_PRO_ROUTE_NAMES.has(navigationRef.getCurrentRoute()?.name)) return;
        setProCompanyId(companyId);
        if (hasActiveSubscription) {
          setAppMode('pro');
          setProAccessValidated(true);
          AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'pro').catch(() => {});
          return;
        }

        setAppMode('user');
        setProAccessValidated(false);
        AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'user').catch(() => {});
        if (companyId) {
          navigationRef.resetRoot({
            index: 0,
            routes: [{ name: 'SubscriptionPlan', params: { companyId } }],
          });
        } else {
          navigationRef.resetRoot({ index: 0, routes: [{ name: 'UserHome' }] });
        }
      })
      .catch(() => {
        if (!PROTECTED_PRO_ROUTE_NAMES.has(navigationRef.getCurrentRoute()?.name)) return;
        setAppMode('user');
        setProAccessValidated(false);
        setProCompanyId('');
        AsyncStorage.setItem(APP_MODE_STORAGE_KEY, 'user').catch(() => {});
        navigationRef.resetRoot({ index: 0, routes: [{ name: 'UserHome' }] });
      })
      .finally(() => {
        proAccessCheckInFlightRef.current = false;
      });
  };

  // Toujours montrer l'onboarding au premier lancement,
  // puis atterrir directement sur Home (invité ou connecté).
  const showOnboardingFirst = !hasSeenOnboarding;
  const handleProAccessValidated = ({ companyId = '' } = {}) => {
    setProCompanyId(String(companyId || ''));
    setProAccessValidated(true);
    setAppMode('pro');
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      linking={linking}
      onStateChange={handleNavigationStateChange}
      onReady={() => {
        flushPendingNavigationActions();
        handleNavigationStateChange();
      }}
    >
      <RootStack.Navigator
        screenOptions={{ headerShown: false }}
        initialRouteName={showOnboardingFirst ? "Onboarding" : proEntryRoute}
      >
        {/* Onboarding — premier lancement uniquement */}
        {showOnboardingFirst && (
          <RootStack.Screen name="Onboarding" component={OnboardingComponent} />
        )}

        {/* Écrans principaux — toujours accessibles */}
        <RootStack.Screen name="UserHome" initialParams={{ appMode: 'user' }}>
          {(props) => <HomeScreen {...props} onProAccessValidated={handleProAccessValidated} />}
        </RootStack.Screen>
        <RootStack.Screen
          name="ProHome"
        >
          {(props) => isProMode && proAccessValidated
            ? <ProHomeScreen {...props} />
            : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen
          name="Home"
          component={HomeScreenComponent}
          initialParams={{ appMode: 'user' }}
        />
        <RootStack.Screen name="CategoryCompanies"  component={CategoryCompaniesComponent} />
        <RootStack.Screen name="BusinessDiscovery" component={BusinessDiscoveryScreen} />
        <RootStack.Screen name="GlobalSearch"       component={GlobalSearchScreen} />
        <RootStack.Screen name="AllCompanies"       component={CategoryCompaniesComponent} />
        <RootStack.Screen name="CreateCompany"      component={CreateCompanyComponent}     />
        <RootStack.Screen name="MyCompany"          component={MyCompanyComponent}         />
        <RootStack.Screen name="Profile"            component={ProfileComponent}           />
        <RootStack.Screen name="Enterprise"         component={EnterpriseScreen}           />
        <RootStack.Screen name="PaymentMethods"     component={PaymentMethodsScreen}       />
        <RootStack.Screen name="SubscriptionPlan" component={ProSubscriptionPlanScreen} initialParams={{ companyId: proCompanyId }} />
        <RootStack.Screen name="MyOrders"           component={MyOrdersScreen}             />
        <RootStack.Screen name="MyAgenda"           component={MyAgendaScreen}             />
        <RootStack.Screen name="MyAIAssistant"     component={MyAIAssistantScreen}         />
        <RootStack.Screen name="ForYou" component={ForYouScreen} />
        <RootStack.Screen name="GrowthOnboarding" component={GrowthOnboardingScreen} />
        <RootStack.Screen name="HelpCenter" component={HelpCenterScreen} />
        <RootStack.Screen name="Referral" component={ReferralScreen} />
        <RootStack.Screen name="GoOnRewards" component={GoOnRewardsScreen} />
        <RootStack.Screen name="GoOnRewardDetail" component={GoOnRewardDetailScreen} />
        <RootStack.Screen name="GoOnRewardsNotifications" component={GoOnRewardsNotificationsScreen} />
        <RootStack.Screen name="GoOnRewardsClaims" component={GoOnRewardsClaimsScreen} />
        <RootStack.Screen name="GoOnPremium" component={GoOnPremiumScreen} />
        <RootStack.Screen name="MarketplaceBrowse" component={MarketplaceBrowseScreen} />
        <RootStack.Screen name="JobApplications">
          {(props) => isProMode && proAccessValidated
            ? <ProMarketplaceListingsScreen {...props} companyId={props.route.params?.companyId} initialListingId={props.route.params?.listingId} />
            : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="Settings"           component={SettingsComponent}          />
        <RootStack.Screen name="Notifications"      component={NotificationsScreen}       />
        <RootStack.Screen name="NotificationDetail" component={NotificationDetailScreen} />
        <RootStack.Screen name="SupportCenter" component={SupportCenterScreen} />
        <RootStack.Screen name="SupportAdmin" component={SupportAdminScreen} />
        <RootStack.Screen name="PromotionDetail" component={PromotionDetailScreen} />
        <RootStack.Screen name="BusinessEventDetail" component={BusinessEventDetailScreen} />
        <RootStack.Screen name="BusinessLocation" component={BusinessLocationScreen} />
        <RootStack.Screen name="PublicBusiness" component={PublicBusinessStack} />
        <RootStack.Screen name="NotificationLabs"   component={NotificationLabsComponent}  />
        <RootStack.Screen name="AnalyticsDashboard" component={AnalyticsDashboardComponent} />
        <RootStack.Screen name="BusinessTimeline">
          {(props) => isProMode && proAccessValidated ? <ProBusinessTimelineScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="BusinessModules">
          {(props) => isProMode && proAccessValidated ? <ProBusinessModulesScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="SuperAdminCatalog">
          {(props) => isProMode && proAccessValidated ? <ProAdminCatalogScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingSummary">
          {(props) => isProMode && proAccessValidated ? <MeetingSummaryScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingActions">
          {(props) => isProMode && proAccessValidated ? <MeetingActionsScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingDecisions">
          {(props) => isProMode && proAccessValidated ? <MeetingDecisionsScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingCoach">
          {(props) => isProMode && proAccessValidated ? <MeetingCoachScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingAnalytics">
          {(props) => isProMode && proAccessValidated ? <MeetingAnalyticsScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingMemory">
          {(props) => isProMode && proAccessValidated ? <MeetingMemoryScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingTimeline">
          {(props) => isProMode && proAccessValidated ? <MeetingTimelineScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingFollowUp">
          {(props) => isProMode && proAccessValidated ? <MeetingFollowUpScreen {...props} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AIHome">
          {(props) => isProMode && proAccessValidated ? <AIHomeScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="TodayBrief">
          {(props) => isProMode && proAccessValidated ? <TodayBriefScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MeetingAssistant">
          {(props) => isProMode && proAccessValidated ? <MeetingAssistantScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="BusinessBrain">
          {(props) => isProMode && proAccessValidated ? <BusinessBrainScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AISearch">
          {(props) => isProMode && proAccessValidated ? <AISearchScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AITasks">
          {(props) => isProMode && proAccessValidated ? <AITasksScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AIFollowUp">
          {(props) => isProMode && proAccessValidated ? <AIFollowUpScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AINotifications">
          {(props) => isProMode && proAccessValidated ? <AINotificationsScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AIMemory">
          {(props) => isProMode && proAccessValidated ? <AIMemoryScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="ExecutiveDashboard">
          {(props) => isProMode && proAccessValidated ? <ExecutiveDashboardScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="PendingActions">
          {(props) => isProMode && proAccessValidated ? <PendingActionsScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="ApprovalCenter">
          {(props) => isProMode && proAccessValidated ? <ApprovalCenterScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="ActionHistory">
          {(props) => isProMode && proAccessValidated ? <ActionHistoryScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AutomationRules">
          {(props) => isProMode && proAccessValidated ? <AutomationRulesScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="WorkflowBuilder">
          {(props) => isProMode && proAccessValidated ? <WorkflowBuilderScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="CommunicationDrafts">
          {(props) => isProMode && proAccessValidated ? <CommunicationDraftsScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AIBusinessBrain">
          {(props) => isProMode && proAccessValidated ? <AIBusinessBrainScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="EnterpriseSearch">
          {(props) => isProMode && proAccessValidated ? <EnterpriseSearchScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="ExecutiveCopilot">
          {(props) => isProMode && proAccessValidated ? <ExecutiveCopilotScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="MemoryGraph">
          {(props) => isProMode && proAccessValidated ? <MemoryGraphScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AIAnalytics">
          {(props) => isProMode && proAccessValidated ? <AIAnalyticsScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="WorkflowAutomation">
          {(props) => isProMode && proAccessValidated ? <WorkflowAutomationScreen {...props} companyId={proCompanyId} /> : <ProAccessPending />}
        </RootStack.Screen>
        <RootStack.Screen name="AcceptTeamInvitation" component={ProAcceptTeamInvitationScreen} />
        <RootStack.Screen name="VideoCall"          component={VideoCallComponent}         />
        <RootStack.Screen name="Calling"             component={CallingScreen}             options={{ animation: 'fade' }} />
        <RootStack.Screen name="IncomingCall"        component={IncomingCallScreen}        options={{ animation: 'fade', gestureEnabled: false }} />
        <RootStack.Screen name="ProSubscriptionPlan" component={ProSubscriptionPlanScreen} />

        {/* Tab bar */}
        <RootStack.Screen name="MainTabs" component={MainTabsComponent} />
        <RootStack.Screen name="ProWorkspace">
          {(props) => isProMode && proAccessValidated ? <ProMainTabs {...props} /> : <ProAccessPending />}
        </RootStack.Screen>

        {/* Auth screens — accessibles depuis partout */}
        <RootStack.Screen name="Login"    component={LoginComponent}    />
        <RootStack.Screen name="Register" component={RegisterComponent} />
      </RootStack.Navigator>
    </NavigationContainer>
  );
}