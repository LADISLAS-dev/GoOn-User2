import React from 'react';
import ProTasksScreen from './ProTasksScreen';

export default function AITasksScreen({ route, companyId, ...props }) {
  return <ProTasksScreen {...props} route={route} companyId={route?.params?.companyId || companyId} />;
}
