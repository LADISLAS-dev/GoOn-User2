// screens/MyCompanyScreen.js
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useRoute } from '@react-navigation/native';
import api from "../services/api";
import { useUser } from "../context/UserContext";
import { useLanguage } from "../context/LanguageContext";

export default function MyCompanyScreen({ navigation }) {
  const { user } = useUser();
  const { t } = useLanguage();
  const route = useRoute();
  const routeCompanyId = String(route?.params?.companyId || '').trim();
  const routeCurrentUserId = String(route?.params?.currentUserId || user?._id || '').trim();
  const routeOnboardingFlow = route?.params?.onboardingFlow === true;
  const routeJustCreatedCompany = route?.params?.justCreatedCompany === true;
  const [companyId, setCompanyId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (routeCompanyId) {
      setError(null);
      setCompanyId(routeCompanyId);
      return;
    }

    loadCompany();
  }, [routeCompanyId]);

  useEffect(() => {
    if (!companyId) return;
    navigation.replace('MainTabs', {
      screen: 'CompanyHome',
      params: {
        screen: 'CompanyOverview',
        params: {
          companyId,
          currentUserId: routeCurrentUserId || user?._id,
          onboardingFlow: routeOnboardingFlow,
          justCreatedCompany: routeJustCreatedCompany,
        },
      },
    });
  }, [companyId, navigation, routeCurrentUserId, routeOnboardingFlow, routeJustCreatedCompany, user?._id]);

  const loadCompany = async () => {
    try {
      const res = await api.get("/companies/me");
      setError(null);
      setCompanyId(res.data._id);
    } catch (err) {
      const message = err?.response?.data?.error || err?.message || t('myCompanyLoadError', 'Unable to load your company.');
      setError(message);
    }
  };

  if (error) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 24,
        }}
      >
        <Text style={{ textAlign: "center" }}>{error}</Text>
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <ActivityIndicator size="large" />
    </View>
  );
}