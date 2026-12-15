import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import GoonSwitch from '../components/GoonSwitch';
import { Check, Copy, Crown, Link2, Lock, Pencil, Plus, Send, ShieldCheck, Sparkles, Users, Video, X } from 'lucide-react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import {
  addCompanyEmployee,
  createCompanyRole,
  createTeamCallRoom,
  getCompanyTeam,
  getTeamCallRoom,
  revokeCompanyInvitation,
  shareTeamCallRoom,
  updateCompanyEmployee,
  updateCompanyRole,
} from '../services/api';

const T = GOON_DESIGN_TOKENS;
const COLORS = {
  background: T.color.light.background,
  surface: T.color.light.surface,
  surfaceRaised: T.color.light.surfaceRaised,
  border: T.color.light.border,
  text: T.color.light.text,
  textSoft: T.color.light.textMuted,
  brand: T.color.brand,
  brandPressed: T.color.brandPressed,
  brandSoft: '#F3E8FB',
  brandBorder: '#E4D3F4',
  orange: '#F47732',
  orangeSoft: '#FFF1E7',
  orangeText: '#C2591B',
  success: T.color.success,
  successSoft: '#E8F6EF',
  danger: T.color.danger,
  dangerSoft: '#FDECEA',
  overlay: 'rgba(25, 23, 29, 0.42)',
};

const MONO_FONT = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

export default function ProTeamScreen({ companyId, navigation }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [team, setTeam] = useState({ roles: [], employees: [], invitations: [], permissions: [], canManage: false });
  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState('staff');
  const [inviteCode, setInviteCode] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [roleEditorVisible, setRoleEditorVisible] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState(null);
  const [roleName, setRoleName] = useState('');
  const [rolePermissions, setRolePermissions] = useState([]);
  const [callRoom, setCallRoom] = useState(null);
  const [callLoading, setCallLoading] = useState(true);
  const [callBusy, setCallBusy] = useState('');
  const [callNotice, setCallNotice] = useState('');
  const [callError, setCallError] = useState('');

  const copy = isFrench
    ? {
        eyebrow: 'ESPACE PROFESSIONNEL',
        close: 'Fermer',
        title: 'Équipe', subtitle: 'Membres et accès de cette entreprise.',
        statMembers: 'membres', statRoles: 'rôles', statInvitations: 'invitations',
        email: 'E-mail à inviter', add: 'Inviter', manager: 'Manager', staff: 'Équipe',
        loading: 'Chargement de l’équipe…', empty: 'Aucun membre ajouté.',
        role: 'Rôle', active: 'Actif', suspended: 'Suspendu', suspend: 'Suspendre',
        reactivate: 'Réactiver', changeRole: 'Attribuer', noAccount: 'Le code sera à saisir dans GoOn. Aucun e-mail automatique n’est envoyé.',
        inviteTitle: 'Inviter un membre', inviteSubtitle: 'Ajoutez un collaborateur par e-mail et choisissez son rôle.',
        inviteCreated: 'Invitation créée. Partagez le code à usage unique.', inviteCode: 'Code d’invitation',
        inviteCodeHint: 'Partagez ce code à usage unique avec la personne invitée.',
        pendingInvitations: 'Invitations en attente', revokeInvite: 'Révoquer', shareInvite: 'Partager le code',
        membersTitle: 'Membres de l’équipe', updated: 'Accès mis à jour.', error: 'Impossible de charger l’équipe.',
        roles: 'Rôles', createRole: 'Créer un rôle', editRole: 'Modifier le rôle', roleSaved: 'Rôle enregistré.',
        roleName: 'Nom du rôle', permissions: 'Permissions', saveRole: 'Enregistrer le rôle',
        noPermissions: 'Aucune permission', systemRole: 'Système', editAction: 'Modifier', manageRoles: 'Gérer les rôles',
        callTitle: 'Visio d’équipe', callSubtitle: 'Créez une salle vidéo et invitez les membres de votre équipe.',
        callStart: 'Démarrer la visio', callCopy: 'Copier le lien', callShare: 'Partager avec l’équipe',
        callRoomLabel: 'Visio d’équipe', callLinkLabel: 'Lien de la salle',
        callStatusReady: 'Salle active', callStatusIdle: 'Aucune salle',
        callHint: 'Toute personne qui a le lien peut entrer. Le micro et la caméra sont gérés dans la salle.',
        callCopied: 'Lien copié.', callShared: (count) => count > 0 ? `Invitation envoyée à ${count} membre${count > 1 ? 's' : ''}.` : 'Aucun autre membre actif à inviter pour le moment.',
        callCreateError: 'Impossible de créer la salle de visio.', callShareError: 'Impossible d’envoyer l’invitation.',
        callOpenError: 'Impossible d’ouvrir la salle de visio.',
      }
    : {
        eyebrow: 'BUSINESS WORKSPACE',
        close: 'Close',
        title: 'Team', subtitle: 'Members and access for this business.',
        statMembers: 'members', statRoles: 'roles', statInvitations: 'invitations',
        email: 'Email to invite', add: 'Invite', manager: 'Manager', staff: 'Staff',
        loading: 'Loading team…', empty: 'No team members added.',
        role: 'Role', active: 'Active', suspended: 'Suspended', suspend: 'Suspend',
        reactivate: 'Reactivate', changeRole: 'Assign', noAccount: 'The invite code is entered in GoOn. No email is sent automatically.',
        inviteTitle: 'Invite a member', inviteSubtitle: 'Add a teammate by email and choose their role.',
        inviteCreated: 'Invitation created. Share the one-time code.', inviteCode: 'Invitation code',
        inviteCodeHint: 'Share this one-time code with the invited person.',
        pendingInvitations: 'Pending invitations', revokeInvite: 'Revoke', shareInvite: 'Share code',
        membersTitle: 'Team members', updated: 'Access updated.', error: 'Unable to load team.',
        roles: 'Roles', createRole: 'Create role', editRole: 'Edit role', roleSaved: 'Role saved.',
        roleName: 'Role name', permissions: 'Permissions', saveRole: 'Save role',
        noPermissions: 'No permissions', systemRole: 'System', editAction: 'Edit', manageRoles: 'Manage roles',
        callTitle: 'Team video call', callSubtitle: 'Create a video room and invite your team members.',
        callStart: 'Start the call', callCopy: 'Copy link', callShare: 'Share with the team',
        callRoomLabel: 'Team video call', callLinkLabel: 'Room link',
        callStatusReady: 'Room active', callStatusIdle: 'No room yet',
        callHint: 'Anyone with the link can join. Microphone and camera are managed inside the room.',
        callCopied: 'Link copied.', callShared: (count) => count > 0 ? `Invitation sent to ${count} member${count > 1 ? 's' : ''}.` : 'No other active member to invite for now.',
        callCreateError: 'Unable to create the video room.', callShareError: 'Unable to send the invitation.',
        callOpenError: 'Unable to open the video room.',
      };

  const loadTeam = useCallback(async () => {
    if (!companyId) {
      setError(copy.error);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      setTeam(await getCompanyTeam(companyId));
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.error);
    } finally {
      setIsLoading(false);
    }
  }, [companyId, copy.error]);

  const loadCallRoom = useCallback(async () => {
    if (!companyId) {
      setCallRoom(null);
      setCallLoading(false);
      return;
    }
    setCallLoading(true);
    try {
      setCallRoom(await getTeamCallRoom(companyId));
    } catch (roomError) {
      setCallRoom(null);
    } finally {
      setCallLoading(false);
    }
  }, [companyId]);

  useFocusEffect(useCallback(() => {
    loadTeam();
    loadCallRoom();
  }, [loadTeam, loadCallRoom]));

  const openCallScreen = (room) => {
    if (!room?.meetingUrl) {
      setCallError(copy.callOpenError);
      return;
    }
    const parentNav = navigation?.getParent?.();
    const rootNav = parentNav?.getParent?.() || parentNav || navigation;
    if (!rootNav?.navigate) {
      setCallError(copy.callOpenError);
      return;
    }
    rootNav.navigate('VideoCall', {
      meetingUrl: room.meetingUrl,
      roomLabel: copy.callRoomLabel,
    });
  };

  const startTeamCall = async () => {
    if (callBusy) return;
    setCallNotice('');
    setCallError('');
    setCallBusy('start');
    try {
      const room = callRoom || await createTeamCallRoom(companyId);
      if (!room) {
        setCallError(copy.callCreateError);
        return;
      }
      setCallRoom(room);
      openCallScreen(room);
    } catch (startError) {
      setCallError(startError?.response?.data?.error || startError?.message || copy.callCreateError);
    } finally {
      setCallBusy('');
    }
  };

  const copyTeamCallLink = async () => {
    if (!callRoom?.meetingUrl) return;
    setCallNotice('');
    setCallError('');
    try {
      const clipboard = await import('expo-clipboard').catch(() => null);
      if (clipboard?.setStringAsync) {
        await clipboard.setStringAsync(callRoom.meetingUrl);
      } else {
        await Share.share({ message: callRoom.meetingUrl });
      }
      setCallNotice(copy.callCopied);
    } catch (copyLinkError) {
      setCallError(copy.callShareError);
    }
  };

  const shareTeamCall = async () => {
    if (callBusy || !callRoom) return;
    setCallNotice('');
    setCallError('');
    setCallBusy('share');
    try {
      const result = await shareTeamCallRoom(companyId, activeLanguage);
      setCallNotice(copy.callShared(Number(result?.sent) || 0));
      if (result?.room) setCallRoom(result.room);
    } catch (shareError) {
      setCallError(shareError?.response?.data?.error || shareError?.message || copy.callShareError);
    } finally {
      setCallBusy('');
    }
  };

  const addMember = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || isSaving) return;

    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const invitation = await addCompanyEmployee(companyId, { email: normalizedEmail, roleKey });
      setEmail('');
      setInviteCode(invitation?.token || '');
      setNotice(copy.inviteCreated);
      await loadTeam();
      if (invitation?.token) {
        const message = isFrench
          ? `Vous êtes invité à rejoindre GoOn. Connectez-vous avec ${normalizedEmail}, puis saisissez ce code dans « Accepter une invitation » : ${invitation.token}`
          : `You are invited to join GoOn. Sign in with ${normalizedEmail}, then enter this code in “Accept invitation”: ${invitation.token}`;
        try {
          await Share.share({ message });
        } catch (shareError) {
          console.warn('Invitation share dismissed:', shareError?.message || shareError);
        }
      }
    } catch (addError) {
      setError(addError?.response?.data?.error || addError?.message || copy.error);
    } finally {
      setIsSaving(false);
    }
  };

  const revokeInvitation = async (invitation) => {
    setError('');
    setNotice('');
    try {
      await revokeCompanyInvitation(invitation._id);
      setNotice(copy.updated);
      await loadTeam();
    } catch (revokeError) {
      setError(revokeError?.response?.data?.error || revokeError?.message || copy.error);
    }
  };

  const updateMember = async (employee, payload) => {
    setError('');
    setNotice('');
    try {
      await updateCompanyEmployee(employee._id, payload);
      setNotice(copy.updated);
      await loadTeam();
    } catch (updateError) {
      setError(updateError?.response?.data?.error || updateError?.message || copy.error);
    }
  };

  const openRoleEditor = (role = null) => {
    setEditingRoleId(role?._id || null);
    setRoleName(role?.name || '');
    setRolePermissions(role?.permissions || []);
    setRoleEditorVisible(true);
    setError('');
  };

  const saveRole = async () => {
    const name = roleName.trim();
    if (!name || isSaving) return;

    setIsSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = { name, permissions: rolePermissions };
      if (editingRoleId) await updateCompanyRole(companyId, editingRoleId, payload);
      else await createCompanyRole(companyId, payload);
      setRoleEditorVisible(false);
      setNotice(copy.roleSaved);
      await loadTeam();
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.error);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleRolePermission = (key, enabled) => {
    setRolePermissions((current) => enabled
      ? [...new Set([...current, key])]
      : current.filter((permission) => permission !== key));
  };

  const activeMembersCount = team.employees.filter((member) => member.status === 'active').length;
  const pendingInvitations = team.invitations || [];

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <View style={styles.heroTopRow}>
            <View style={styles.eyebrowPill}>
              <Sparkles size={12} color={COLORS.brand} />
              <Text style={styles.eyebrow}>{copy.eyebrow}</Text>
            </View>
            <View style={styles.heroCountPill}>
              <Users size={13} color={COLORS.brand} />
              <Text style={styles.heroCountText}>{activeMembersCount} {copy.active.toLowerCase()}</Text>
            </View>
          </View>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{team.employees.length}</Text>
              <Text style={styles.statLabel}>{copy.statMembers}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{team.roles.length}</Text>
              <Text style={styles.statLabel}>{copy.statRoles}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statValue, pendingInvitations.length > 0 && styles.statValueAccent]}>{pendingInvitations.length}</Text>
              <Text style={styles.statLabel}>{copy.statInvitations}</Text>
            </View>
          </View>
        </View>

        {!!notice && (
          <View style={styles.feedbackBannerSuccess} accessibilityRole="alert">
            <Check size={16} color={COLORS.success} />
            <Text style={styles.feedbackTextSuccess}>{notice}</Text>
          </View>
        )}
        {!!callNotice && (
          <View style={styles.feedbackBannerSuccess} accessibilityRole="alert">
            <Check size={16} color={COLORS.success} />
            <Text style={styles.feedbackTextSuccess}>{callNotice}</Text>
          </View>
        )}
        {!!error && (
          <View style={styles.feedbackBannerError} accessibilityRole="alert">
            <X size={16} color={COLORS.danger} />
            <Text style={styles.feedbackTextError}>{error}</Text>
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.callTopRow}>
            <View style={styles.callIconBadge}>
              <Video size={20} color={COLORS.brand} />
            </View>
            <View style={styles.callHeading}>
              <Text style={styles.cardTitle}>{copy.callTitle}</Text>
              <Text style={styles.cardSubtitle}>{copy.callSubtitle}</Text>
            </View>
            {!callLoading && (
              <View style={[styles.statusBadge, callRoom ? styles.statusBadgeLive : styles.statusBadgeIdle]}>
                <View style={[styles.statusDot, { backgroundColor: callRoom ? COLORS.orange : '#A8A1AA' }]} />
                <Text style={[styles.statusBadgeText, callRoom ? styles.statusBadgeTextLive : styles.statusBadgeTextIdle]}>
                  {callRoom ? copy.callStatusReady : copy.callStatusIdle}
                </Text>
              </View>
            )}
          </View>

          {callLoading ? (
            <View style={styles.inlineLoader}><ActivityIndicator size="small" color={COLORS.brand} /></View>
          ) : (
            <>
              <View style={styles.callActions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={copy.callStart}
                  style={[styles.primaryButton, !!callBusy && styles.buttonDisabled]}
                  disabled={!!callBusy}
                  onPress={startTeamCall}
                  activeOpacity={0.85}
                >
                  <Video size={16} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>{callBusy === 'start' ? '…' : copy.callStart}</Text>
                </TouchableOpacity>
                {!!callRoom && (
                  <>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={copy.callCopy}
                      style={styles.secondaryButton}
                      onPress={copyTeamCallLink}
                      activeOpacity={0.8}
                    >
                      <Copy size={15} color={COLORS.brand} />
                      <Text style={styles.secondaryButtonText}>{copy.callCopy}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={copy.callShare}
                      style={[styles.secondaryButton, !!callBusy && styles.buttonDisabled]}
                      disabled={!!callBusy}
                      onPress={shareTeamCall}
                      activeOpacity={0.8}
                    >
                      <Send size={15} color={COLORS.brand} />
                      <Text style={styles.secondaryButtonText}>{callBusy === 'share' ? '…' : copy.callShare}</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
              {!!callRoom && (
                <View style={styles.callLinkBox}>
                  <View style={styles.callLinkIcon}>
                    <Link2 size={15} color={COLORS.brand} />
                  </View>
                  <View style={styles.callLinkCopy}>
                    <Text style={styles.callLinkLabel}>{copy.callLinkLabel}</Text>
                    <Text selectable style={styles.callLink} numberOfLines={1}>{callRoom.meetingUrl}</Text>
                  </View>
                </View>
              )}
              <Text style={styles.helperText}>{copy.callHint}</Text>
            </>
          )}

          {!!callError && (
            <View style={styles.callErrorBox} accessibilityRole="alert">
              <Text style={styles.callErrorText}>{callError}</Text>
            </View>
          )}
        </View>

        {team.canManage && (
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionHeadIcon}>
                <Users size={18} color={COLORS.brand} />
              </View>
              <View style={styles.sectionHeadCopy}>
                <Text style={styles.cardTitle}>{copy.inviteTitle}</Text>
                <Text style={styles.cardSubtitle}>{copy.inviteSubtitle}</Text>
              </View>
            </View>

            <Text style={styles.fieldLabel}>{copy.email}</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder={copy.email}
              placeholderTextColor="#9A94A2"
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.emailInput}
              accessibilityLabel={copy.email}
            />

            <Text style={styles.fieldLabel}>{copy.role}</Text>
            <View style={styles.roleChoices}>
              {team.roles.map((role) => {
                const selected = roleKey === role.key;
                return (
                  <TouchableOpacity
                    key={role._id}
                    style={[styles.roleChoice, selected && styles.roleChoiceSelected]}
                    onPress={() => setRoleKey(role.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    activeOpacity={0.8}
                  >
                    {selected ? <Check size={13} color={COLORS.brand} /> : null}
                    <Text style={[styles.roleChoiceText, selected && styles.roleChoiceTextSelected]}>{role.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={[styles.primaryButton, styles.fullWidthButton, (!email.trim() || isSaving) && styles.buttonDisabled]}
              onPress={addMember}
              disabled={!email.trim() || isSaving}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={copy.add}
            >
              <Plus size={16} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>{isSaving ? '…' : copy.add}</Text>
            </TouchableOpacity>
            <Text style={styles.helperText}>{copy.noAccount}</Text>

            {!!inviteCode && (
              <View style={styles.inviteCodeCard}>
                <View style={styles.inviteCodeHead}>
                  <View style={styles.inviteCodeIcon}>
                    <ShieldCheck size={16} color={COLORS.brand} />
                  </View>
                  <Text style={styles.inviteCodeLabel}>{copy.inviteCode}</Text>
                </View>
                <Text selectable style={styles.inviteCode}>{inviteCode}</Text>
                <Text style={styles.inviteCodeHint}>{copy.inviteCodeHint}</Text>
              </View>
            )}
          </View>
        )}

        {team.canManage && (
          <View style={styles.card}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionHeadIcon}>
                <ShieldCheck size={18} color={COLORS.brand} />
              </View>
              <View style={styles.sectionHeadCopy}>
                <Text style={styles.cardTitle}>{copy.roles}</Text>
                <Text style={styles.cardSubtitle}>{copy.manageRoles}</Text>
              </View>
              <TouchableOpacity
                style={styles.pillButton}
                onPress={() => openRoleEditor()}
                accessibilityRole="button"
                accessibilityLabel={copy.createRole}
                activeOpacity={0.8}
              >
                <Plus size={14} color={COLORS.brand} />
                <Text style={styles.pillButtonText}>{copy.createRole}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.roleList}>
              {team.roles.map((role) => (
                <TouchableOpacity
                  key={role._id}
                  style={[styles.roleCard, role.isSystem && styles.roleCardSystem]}
                  disabled={role.isSystem}
                  onPress={() => openRoleEditor(role)}
                  accessibilityRole="button"
                  accessibilityLabel={`${role.name} · ${copy.editAction}`}
                  activeOpacity={0.8}
                >
                  <View style={[styles.roleIconTile, role.isSystem && styles.roleIconTileSystem]}>
                    {role.isSystem ? <Crown size={16} color={COLORS.orangeText} /> : <ShieldCheck size={16} color={COLORS.brand} />}
                  </View>
                  <View style={styles.roleSummaryCopy}>
                    <Text style={styles.roleSummaryName} numberOfLines={1}>{role.name}</Text>
                    <Text style={styles.roleSummaryMeta}>
                      {role.permissions?.length || 0} {copy.permissions.toLowerCase()}
                    </Text>
                  </View>
                  {role.isSystem ? (
                    <View style={styles.systemBadge}>
                      <Lock size={11} color={COLORS.textSoft} />
                      <Text style={styles.systemBadgeText}>{copy.systemRole}</Text>
                    </View>
                  ) : (
                    <View style={styles.roleEditBadge}>
                      <Pencil size={14} color={COLORS.brand} />
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        <View style={styles.membersSection}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>{copy.membersTitle}</Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{team.employees.length}</Text>
            </View>
          </View>

          {team.canManage && pendingInvitations.length > 0 && (
            <View style={styles.pendingCard}>
              <View style={styles.pendingHead}>
                <Send size={15} color={COLORS.orangeText} />
                <Text style={styles.pendingTitle}>{copy.pendingInvitations}</Text>
                <View style={styles.pendingCount}><Text style={styles.pendingCountText}>{pendingInvitations.length}</Text></View>
              </View>
              {pendingInvitations.map((invitation) => (
                <View key={invitation._id} style={styles.invitationRow}>
                  <View style={styles.invitationAvatar}>
                    <Text style={styles.invitationAvatarText}>{String(invitation.email || '?').trim().charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={styles.memberInfo}>
                    <Text selectable style={styles.memberName} numberOfLines={1}>{invitation.email}</Text>
                    <Text style={styles.memberEmail} numberOfLines={1}>{invitation.roleId?.name || copy.staff}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.ghostDangerButton}
                    onPress={() => revokeInvitation(invitation)}
                    accessibilityRole="button"
                    accessibilityLabel={`${copy.revokeInvite} ${invitation.email}`}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.ghostDangerButtonText}>{copy.revokeInvite}</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {isLoading ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator size="small" color={COLORS.brand} />
              <Text style={styles.loadingText}>{copy.loading}</Text>
            </View>
          ) : team.employees.length ? (
            <View style={styles.memberList}>
              {team.employees.map((item) => {
                const user = item.userId || {};
                const role = item.roleId || {};
                const isActive = item.status === 'active';
                const displayName = user.name || user.email || 'GoOn user';
                const initial = String(displayName).trim().charAt(0).toUpperCase();
                return (
                  <View key={String(item._id)} style={styles.memberCard}>
                    <View style={styles.memberTopRow}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{initial}</Text>
                      </View>
                      <View style={styles.memberInfo}>
                        <Text selectable style={styles.memberName} numberOfLines={1}>{displayName}</Text>
                        <Text selectable style={styles.memberEmail} numberOfLines={1}>{user.email || ''}</Text>
                        <View style={styles.memberMeta}>
                          <View style={styles.rolePill}>
                            <Text style={styles.rolePillText} numberOfLines={1}>{role.name || role.key}</Text>
                          </View>
                          <View style={[styles.statusPill, isActive ? styles.statusPillActive : styles.statusPillSuspended]}>
                            <View style={[styles.statusDot, { backgroundColor: isActive ? COLORS.success : COLORS.danger }]} />
                            <Text style={[styles.statusPillText, isActive ? styles.statusPillTextActive : styles.statusPillTextSuspended]}>
                              {isActive ? copy.active : copy.suspended}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>

                    {team.canManage && (
                      <View style={styles.memberActions}>
                        {team.roles.filter((availableRole) => availableRole.key !== role.key).map((availableRole) => (
                          <TouchableOpacity
                            key={availableRole._id}
                            style={styles.actionChip}
                            onPress={() => updateMember(item, { roleKey: availableRole.key })}
                            accessibilityRole="button"
                            accessibilityLabel={`${copy.changeRole}: ${availableRole.name}`}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.actionChipText}>{copy.changeRole} · {availableRole.name}</Text>
                          </TouchableOpacity>
                        ))}
                        <TouchableOpacity
                          style={[styles.actionChip, isActive ? styles.actionChipDanger : styles.actionChipSuccess]}
                          onPress={() => updateMember(item, { status: isActive ? 'suspended' : 'active' })}
                          accessibilityRole="button"
                          activeOpacity={0.8}
                        >
                          <Text style={[styles.actionChipText, isActive ? styles.actionChipTextDanger : styles.actionChipTextSuccess]}>
                            {isActive ? copy.suspend : copy.reactivate}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          ) : error ? null : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Users size={22} color={COLORS.brand} />
              </View>
              <Text style={styles.emptyTitle}>{copy.empty}</Text>
              <Text style={styles.emptyHint}>{copy.inviteSubtitle}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      <Modal visible={roleEditorVisible} transparent animationType="slide" onRequestClose={() => setRoleEditorVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderCopy}>
                <Text style={styles.modalTitle}>{editingRoleId ? copy.editRole : copy.createRole}</Text>
                <Text style={styles.modalSubtitle}>{copy.manageRoles}</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={copy.close}
                onPress={() => setRoleEditorVisible(false)}
                style={styles.modalClose}
                activeOpacity={0.8}
              >
                <X size={18} color={COLORS.textSoft} />
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>{copy.roleName}</Text>
            <TextInput
              value={roleName}
              onChangeText={setRoleName}
              placeholder={copy.roleName}
              placeholderTextColor="#9A94A2"
              maxLength={60}
              style={styles.emailInput}
              accessibilityLabel={copy.roleName}
            />

            <View style={styles.permissionsHeaderRow}>
              <Text style={styles.fieldLabel}>{copy.permissions}</Text>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{rolePermissions.length}</Text>
              </View>
            </View>
            <FlatList
              data={team.permissions}
              keyExtractor={(permission) => permission.key}
              style={styles.permissionList}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => {
                const label = item.labels?.[activeLanguage] || item.labels?.en || item.key;
                const enabled = rolePermissions.includes(item.key);
                return (
                  <View style={styles.permissionRow}>
                    <Text style={styles.permissionLabel}>{label}</Text>
                    <GoonSwitch
                      value={enabled}
                      onValueChange={(value) => toggleRolePermission(item.key, value)}
                      trackColor={{ false: '#D8D3E0', true: COLORS.brand }}
                      thumbColor="#FFFFFF"
                      accessibilityLabel={label}
                    />
                  </View>
                );
              }}
              ListEmptyComponent={<Text style={styles.helperText}>{copy.noPermissions}</Text>}
            />
            <TouchableOpacity
              style={[styles.primaryButton, styles.fullWidthButton, (!roleName.trim() || isSaving) && styles.buttonDisabled]}
              onPress={saveRole}
              disabled={!roleName.trim() || isSaving}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Check size={16} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>{isSaving ? '…' : copy.saveRole}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 150, gap: 14, maxWidth: 680, width: '100%', alignSelf: 'center' },

  hero: { gap: 8, paddingHorizontal: 4, paddingTop: 4 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  eyebrowPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: T.radius.pill, backgroundColor: COLORS.brandSoft },
  eyebrow: { color: COLORS.brand, fontSize: T.type.eyebrow, fontWeight: '800', letterSpacing: 1.1 },
  heroCountPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: T.radius.pill, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  heroCountText: { color: COLORS.textSoft, fontSize: 11, fontWeight: '700' },
  title: { color: COLORS.text, fontSize: T.type.title, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { color: COLORS.textSoft, fontSize: T.type.body, lineHeight: 21 },
  statsRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  statCard: { flex: 1, paddingVertical: 12, paddingHorizontal: 12, borderRadius: T.radius.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  statValue: { color: COLORS.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  statValueAccent: { color: COLORS.orange },
  statLabel: { color: COLORS.textSoft, fontSize: 11, fontWeight: '600', marginTop: 2 },

  feedbackBannerSuccess: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: T.radius.card, backgroundColor: COLORS.successSoft, borderWidth: 1, borderColor: '#CBE9DA' },
  feedbackTextSuccess: { flex: 1, color: COLORS.success, fontSize: T.type.compact, fontWeight: '600', lineHeight: 18 },
  feedbackBannerError: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: T.radius.card, backgroundColor: COLORS.dangerSoft, borderWidth: 1, borderColor: '#F4CDC8' },
  feedbackTextError: { flex: 1, color: COLORS.danger, fontSize: T.type.compact, fontWeight: '600', lineHeight: 18 },

  card: { backgroundColor: COLORS.surface, borderRadius: T.radius.panel, borderWidth: 1, borderColor: COLORS.border, padding: 16, gap: 12, shadowColor: '#100D13', shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  cardTitle: { color: COLORS.text, fontSize: T.type.cardTitle, fontWeight: '800' },
  cardSubtitle: { color: COLORS.textSoft, fontSize: T.type.caption, lineHeight: 17, marginTop: 2 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionHeadIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  sectionHeadCopy: { flex: 1, minWidth: 0 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, marginTop: 4 },
  sectionTitle: { color: COLORS.text, fontSize: T.type.subtitle, fontWeight: '800' },
  countPill: { minWidth: 24, height: 22, paddingHorizontal: 7, borderRadius: T.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  countPillText: { color: COLORS.brand, fontSize: 11, fontWeight: '800' },

  callTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  callIconBadge: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  callHeading: { flex: 1, minWidth: 0 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: T.radius.pill, borderWidth: 1 },
  statusBadgeLive: { backgroundColor: COLORS.orangeSoft, borderColor: '#FAD7C2' },
  statusBadgeIdle: { backgroundColor: COLORS.surfaceRaised, borderColor: COLORS.border },
  statusBadgeText: { fontSize: 10, fontWeight: '800' },
  statusBadgeTextLive: { color: COLORS.orangeText },
  statusBadgeTextIdle: { color: COLORS.textSoft },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  inlineLoader: { paddingVertical: 14, alignItems: 'center' },
  callActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: T.radius.card, backgroundColor: COLORS.brand, shadowColor: COLORS.brand, shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  primaryButtonText: { color: '#FFFFFF', fontSize: T.type.compact, fontWeight: '800' },
  fullWidthButton: { width: '100%', marginTop: 2 },
  secondaryButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14, borderRadius: T.radius.card, backgroundColor: COLORS.brandSoft, borderWidth: 1, borderColor: COLORS.brandBorder },
  secondaryButtonText: { color: COLORS.brand, fontSize: T.type.compact, fontWeight: '700' },
  buttonDisabled: { opacity: 0.55 },
  callLinkBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: T.radius.card, backgroundColor: '#FAF7FD', borderWidth: 1, borderColor: COLORS.brandBorder },
  callLinkIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  callLinkCopy: { flex: 1, minWidth: 0 },
  callLinkLabel: { color: COLORS.textSoft, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  callLink: { color: COLORS.text, fontSize: T.type.caption, fontWeight: '700', marginTop: 2 },
  helperText: { color: COLORS.textSoft, fontSize: T.type.caption, lineHeight: 17 },
  callErrorBox: { paddingHorizontal: 11, paddingVertical: 9, borderRadius: T.radius.control, backgroundColor: COLORS.dangerSoft },
  callErrorText: { color: COLORS.danger, fontSize: T.type.caption, fontWeight: '600', lineHeight: 17 },

  fieldLabel: { color: COLORS.textSoft, fontSize: 11, fontWeight: '700', marginBottom: -4 },
  emailInput: { minHeight: 46, paddingHorizontal: 13, borderRadius: T.radius.card, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FBFAFC', color: COLORS.text, fontSize: T.type.body, fontWeight: '500' },
  roleChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleChoice: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, borderRadius: T.radius.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  roleChoiceSelected: { borderColor: COLORS.brand, backgroundColor: COLORS.brandSoft },
  roleChoiceText: { color: COLORS.textSoft, fontSize: T.type.compact, fontWeight: '700' },
  roleChoiceTextSelected: { color: COLORS.brand },
  inviteCodeCard: { gap: 8, padding: 13, borderRadius: T.radius.card, backgroundColor: '#FAF7FD', borderWidth: 1, borderColor: COLORS.brandBorder },
  inviteCodeHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  inviteCodeIcon: { width: 26, height: 26, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  inviteCodeLabel: { color: COLORS.text, fontSize: T.type.compact, fontWeight: '800' },
  inviteCode: { color: COLORS.brand, fontSize: 15, fontWeight: '800', letterSpacing: 0.4, fontFamily: MONO_FONT },
  inviteCodeHint: { color: COLORS.textSoft, fontSize: T.type.caption, lineHeight: 17 },

  pillButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, borderRadius: T.radius.pill, backgroundColor: COLORS.brandSoft, borderWidth: 1, borderColor: COLORS.brandBorder },
  pillButtonText: { color: COLORS.brand, fontSize: 11, fontWeight: '800' },
  roleList: { gap: 8 },
  roleCard: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, paddingVertical: 10, borderRadius: T.radius.card, backgroundColor: '#FBFAFC', borderWidth: 1, borderColor: COLORS.border },
  roleCardSystem: { backgroundColor: COLORS.surface },
  roleIconTile: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  roleIconTileSystem: { backgroundColor: COLORS.orangeSoft },
  roleSummaryCopy: { flex: 1, minWidth: 0 },
  roleSummaryName: { color: COLORS.text, fontSize: T.type.cardTitle, fontWeight: '800' },
  roleSummaryMeta: { color: COLORS.textSoft, fontSize: T.type.caption, marginTop: 2 },
  roleEditBadge: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  systemBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: T.radius.pill, backgroundColor: COLORS.surfaceRaised },
  systemBadgeText: { color: COLORS.textSoft, fontSize: 10, fontWeight: '700' },

  membersSection: { gap: 10 },
  pendingCard: { gap: 10, padding: 14, borderRadius: T.radius.panel, backgroundColor: COLORS.orangeSoft, borderWidth: 1, borderColor: '#FAD7C2' },
  pendingHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  pendingTitle: { flex: 1, color: COLORS.orangeText, fontSize: T.type.cardTitle, fontWeight: '800' },
  pendingCount: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: T.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  pendingCountText: { color: COLORS.orangeText, fontSize: 11, fontWeight: '800' },
  invitationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: T.radius.card, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: '#F1E2D6' },
  invitationAvatar: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.orangeSoft },
  invitationAvatarText: { color: COLORS.orangeText, fontSize: 14, fontWeight: '800' },
  ghostDangerButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: T.radius.control, backgroundColor: COLORS.dangerSoft },
  ghostDangerButtonText: { color: COLORS.danger, fontSize: 11, fontWeight: '800' },
  loadingCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 28, borderRadius: T.radius.panel, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  loadingText: { color: COLORS.textSoft, fontSize: T.type.compact, fontWeight: '600' },
  memberList: { gap: 10 },
  memberCard: { padding: 13, gap: 11, borderRadius: T.radius.panel, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, shadowColor: '#100D13', shadowOpacity: 0.03, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  memberTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  avatar: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  avatarText: { color: COLORS.brand, fontSize: 17, fontWeight: '800' },
  memberInfo: { flex: 1, minWidth: 0 },
  memberName: { color: COLORS.text, fontSize: T.type.cardTitle, fontWeight: '800' },
  memberEmail: { color: COLORS.textSoft, fontSize: T.type.caption, marginTop: 2 },
  memberMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 7 },
  rolePill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: T.radius.pill, backgroundColor: COLORS.brandSoft, maxWidth: '60%' },
  rolePillText: { color: COLORS.brand, fontSize: 10, fontWeight: '800' },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: T.radius.pill },
  statusPillActive: { backgroundColor: COLORS.successSoft },
  statusPillSuspended: { backgroundColor: COLORS.dangerSoft },
  statusPillText: { fontSize: 10, fontWeight: '800' },
  statusPillTextActive: { color: COLORS.success },
  statusPillTextSuspended: { color: COLORS.danger },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingTop: 2 },
  actionChip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: T.radius.control, backgroundColor: COLORS.surfaceRaised, borderWidth: 1, borderColor: COLORS.border },
  actionChipDanger: { backgroundColor: COLORS.dangerSoft, borderColor: '#F4CDC8' },
  actionChipSuccess: { backgroundColor: COLORS.successSoft, borderColor: '#CBE9DA' },
  actionChipText: { color: COLORS.textSoft, fontSize: 11, fontWeight: '700' },
  actionChipTextDanger: { color: COLORS.danger },
  actionChipTextSuccess: { color: COLORS.success },
  emptyCard: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 20, borderRadius: T.radius.panel, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  emptyIconWrap: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandSoft },
  emptyTitle: { color: COLORS.text, fontSize: T.type.cardTitle, fontWeight: '800' },
  emptyHint: { color: COLORS.textSoft, fontSize: T.type.caption, textAlign: 'center', lineHeight: 17 },

  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: COLORS.overlay },
  modalSheet: { maxHeight: '86%', backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 28, gap: 12 },
  modalHandle: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, backgroundColor: '#DCD5E6', marginBottom: 4 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalHeaderCopy: { flex: 1, minWidth: 0 },
  modalTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  modalSubtitle: { color: COLORS.textSoft, fontSize: T.type.caption, marginTop: 2 },
  modalClose: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surfaceRaised },
  permissionsHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  permissionList: { flexGrow: 0, maxHeight: 330 },
  permissionRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: 1, borderBottomColor: '#EFECF2' },
  permissionLabel: { flex: 1, color: COLORS.text, fontSize: T.type.compact, fontWeight: '600', paddingRight: 8 },
});
