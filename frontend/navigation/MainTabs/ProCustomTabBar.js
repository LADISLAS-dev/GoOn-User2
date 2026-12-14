// components/CustomTabBar.js
import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Platform, ScrollView } from "react-native";
import {
  BarChart3, Building2, CalendarDays, ClipboardList, Circle, FileText, FolderOpen,
  Gift, GitBranch, History, Info, ListChecks, MessageCircle, Package, PartyPopper,
  Receipt, ShoppingBag, Users,
} from 'lucide-react-native';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNotifications } from "../../context/NotificationContext";
import { useLanguage } from "../../context/LanguageContext";
import { useUser } from "../../context/UserContext";
import AuthPromptModal from "../../components/AuthPromptModal";

const PURPLE = "#7C3AED";
const PRIMARY_TABS = ['CompanyHome', 'MarketplaceListings', 'Booking', 'Messages', 'About'];

export function orderProfessionalTabs(routes, moduleConfigs) {
  const navigationOrder = new Map(
    (moduleConfigs || []).map((module, index) => [module.screen, index])
  );
  return [...routes].sort((left, right) => {
    const leftPrimary = PRIMARY_TABS.indexOf(left.name);
    const rightPrimary = PRIMARY_TABS.indexOf(right.name);
    if (leftPrimary !== -1 || rightPrimary !== -1) {
      if (leftPrimary === -1) return 1;
      if (rightPrimary === -1) return -1;
      return leftPrimary - rightPrimary;
    }
    const leftOrder = navigationOrder.get(left.name) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = navigationOrder.get(right.name) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder;
  });
}

const TAB_CONFIG = {
  Home:     { label: "Home"     },
  CompanyHome: { label: "My company" },
  MarketplaceListings: { label: "Classifieds" },
  Booking:  { label: "Booking"  },
  Messages: { label: "Messages" },
  Analytics: { label: "Analytics" },
  Customers: { label: "Customers" },
  Team: { label: "Team" },
  AuditLogs: { label: "Activity" },
  Inventory: { label: "Stock" },
  Procurement: { label: "Purchasing" },
  Invoices: { label: "Invoices" },
  SalesOrders: { label: "Sales" },
  Loyalty: { label: "Loyalty" },
  BusinessEvents: { label: "Events" },
  Tasks: { label: "Tasks" },
  Workflows: { label: "Workflows" },
  Documents: { label: "Documents" },
  About:    { label: "About"    },
};

// One simple line icon per tab, so the bar reads like a real app menu.
const TAB_ICONS = {
  Home: Building2,
  CompanyHome: Building2,
  MarketplaceListings: ClipboardList,
  Booking: CalendarDays,
  Messages: MessageCircle,
  Analytics: BarChart3,
  Customers: Users,
  Team: Users,
  AuditLogs: History,
  Inventory: Package,
  Procurement: Receipt,
  Invoices: FileText,
  SalesOrders: ShoppingBag,
  Loyalty: Gift,
  BusinessEvents: PartyPopper,
  Tasks: ListChecks,
  Workflows: GitBranch,
  Documents: FolderOpen,
  About: Info,
};

export default function CustomTabBar({
  state,
  navigation,
  descriptors,
  defaultCompanyId,
  defaultCurrentUserId,
  moduleConfigs,
  isRestaurantCompany = false,
  isBeautyCompany = false,
}) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef(null);
  const tabOffsetsRef = useRef({});
  const { notifications = [] } = useNotifications();
  const { t, activeLanguage } = useLanguage();
  const { isGuest } = useUser();
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  const GUEST_RESTRICTED_TABS = ['Booking', 'Messages'];

  const handleTabPress = (route, defaultPress) => {
    if (isGuest && GUEST_RESTRICTED_TABS.includes(route.name)) {
      setShowAuthPrompt(true);
      return;
    }
    defaultPress();
  };

  const focusedRouteKey = state.routes[state.index]?.key;
  const focusedOptions = descriptors?.[focusedRouteKey]?.options || {};
  const tabBarStyle = focusedOptions.tabBarStyle;
  // All hooks must run before the early return below, otherwise the hook count changes.
  // Keep the active tab visible: the bar scrolls and the active pill can sit off screen.
  useEffect(() => {
    const focused = state.routes[state.index];
    const offset = focused ? tabOffsetsRef.current[focused.key] : null;
    if (!offset) return;
    scrollRef.current?.scrollTo?.({ x: Math.max(0, offset.x - 72), animated: true });
  }, [state.index, state.routes]);

  const shouldHide = Array.isArray(tabBarStyle)
    ? tabBarStyle.some((style) => style?.display === "none")
    : tabBarStyle?.display === "none";

  if (shouldHide) return null;

  const messageUnreadCount = notifications.filter(
    (n) => n?.type === "message" && !n?.read
  ).length;

  const bookingUnreadCount = notifications.filter((n) => {
    if (n?.read) return false;
    if (n?.type !== "appointment") return false;
    // Show badge for newly created appointment requests.
    return String(n?.status || "").toLowerCase() === "pending";
  }).length;

  const orderedRoutes = orderProfessionalTabs(state.routes, moduleConfigs);

  return (
    <>
    <View style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 6) }]}>
      <View style={styles.bar}>
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsContent}
        >
        {orderedRoutes.map((route) => {
          const isFocused = state.routes[state.index]?.key === route.key;
          const baseCfg = TAB_CONFIG[route.name] || { label: route.name };
          const TabIcon = TAB_ICONS[route.name] || Circle;
          const moduleConfig = moduleConfigs?.find(
            (module) => module.screen === route.name && module.enabled !== false
          );
          const cfg = {
            ...baseCfg,
            label: route.name === 'MarketplaceListings' ? (activeLanguage === 'fr' ? 'Annonces' : 'Classifieds') : moduleConfig?.navigationLabel || moduleConfig?.labels?.[activeLanguage] ||
              (route.name === "Home"
                ? t('tabHome')
                : route.name === "CompanyHome"
                  ? t('company', activeLanguage === 'fr' ? 'Entreprise' : 'Company')
                : route.name === "Booking"
                  ? t('tabBooking')
                  : route.name === "Messages"
                    ? t('tabMessages')
                    : route.name === "About"
                      ? t('tabAbout')
                      : baseCfg.label),
          };

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (event.defaultPrevented) return;

            if (isGuest && GUEST_RESTRICTED_TABS.includes(route.name)) {
              setShowAuthPrompt(true);
              return;
            }

            if (route.name === "CompanyHome") {
              const routeParams = route?.params || {};
              const nestedParams = routeParams?.params || {};

              const companyId =
                routeParams?.companyId ||
                nestedParams?.companyId ||
                defaultCompanyId;

              const currentUserId =
                routeParams?.currentUserId ||
                nestedParams?.currentUserId ||
                defaultCurrentUserId;

              if (companyId) {
                navigation.navigate("CompanyHome", {
                  screen: isRestaurantCompany ? "RestaurantDashboard" : isBeautyCompany ? "BeautyDashboard" : "BusinessDashboard",
                  params: {
                    companyId,
                    ...(currentUserId ? { currentUserId } : {}),
                  },
                });
              } else {
                // Keep current stack state instead of overriding with undefined params.
                navigation.navigate("CompanyHome");
              }
              return;
            }

            if (!isFocused) {
              navigation.navigate(route.name);
            }
          };

          return isFocused ? (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              onLayout={(event) => { tabOffsetsRef.current[route.key] = event.nativeEvent.layout; }}
              style={styles.activePill}
              activeOpacity={0.85}
            >
              {route.name === "Messages" && messageUnreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{messageUnreadCount > 9 ? "9+" : messageUnreadCount}</Text>
                </View>
              ) : null}
              {route.name === "Booking" && bookingUnreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{bookingUnreadCount > 9 ? "9+" : bookingUnreadCount}</Text>
                </View>
              ) : null}
              <TabIcon size={18} color="#FFFFFF" strokeWidth={2.2} />
              <Text style={styles.activeLabel}>{cfg.label}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              onLayout={(event) => { tabOffsetsRef.current[route.key] = event.nativeEvent.layout; }}
              style={styles.iconBtn}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel={cfg.label}
            >
              {route.name === "Messages" && messageUnreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{messageUnreadCount > 9 ? "9+" : messageUnreadCount}</Text>
                </View>
              ) : null}
              {route.name === "Booking" && bookingUnreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{bookingUnreadCount > 9 ? "9+" : bookingUnreadCount}</Text>
                </View>
              ) : null}
              <TabIcon size={22} color="rgba(255,255,255,0.62)" strokeWidth={2} />
            </TouchableOpacity>
          );
        })}
        </ScrollView>
      </View>
    </View>
    <AuthPromptModal
      visible={showAuthPrompt}
      onClose={() => setShowAuthPrompt(false)}
      onSignIn={() => { setShowAuthPrompt(false); navigation.navigate('Login'); }}
      onSignUp={() => { setShowAuthPrompt(false); navigation.navigate('Register'); }}
      onContinueAsGuest={() => setShowAuthPrompt(false)}
    />
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: "transparent",
  },
  bar: {
    backgroundColor: "rgba(20, 18, 30, 0.92)",
    borderRadius: 60,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderWidth: 0.5,
    borderColor: "rgba(255,255,255,0.1)",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.35,
        shadowOffset: { width: 0, height: 8 },
        shadowRadius: 20,
      },
      android: { elevation: 14 },
    }),
  },
  tabsContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  activePill: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: PURPLE,
    borderRadius: 40,
    paddingVertical: 8,
    paddingHorizontal: 16,
    gap: 7,
  },
  activeIcon: { fontSize: 16 },
  activeLabel: { color: "#fff", fontSize: 14, fontWeight: "600" },
  iconBtn:     { flexShrink: 0, padding: 6, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: -4,
    right: -6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  badgeText: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 12,
  },
  inactiveIcon: { fontSize: 22, opacity: 0.5 },
  inactiveLabel: { color: '#FFFFFF', fontSize: 10, fontWeight: '600' },
});
