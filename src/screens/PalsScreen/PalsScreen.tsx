import React, {useState, useEffect, useCallback, useContext} from 'react';
import {View, FlatList, ScrollView, RefreshControl} from 'react-native';
import {Text} from 'react-native-paper';
import {observer} from 'mobx-react-lite';

import {PlusIcon} from '../../assets/icons';

import {useTheme} from '../../hooks';
import {createStyles} from './styles';
import {handlePalByType, isLocalPal} from '../../utils/pal-type-guards';
import {L10nContext} from '../../utils';

// Components
import {
  BottomActionBar,
  BottomActionType,
  ExpandableSearch,
  SquarePalCard,
  ProfileSheet,
} from './components';

// Unified pal sheet component
import {PalSheet} from '../../components/PalsSheets';
import {AuthSheet, PalDetailSheet} from '../../components/PalsHub';

// Pal template factories
import {
  createNewAssistantPal,
  createNewRoleplayPal,
  createNewVideoPal,
  preparePalForEditing,
} from '../../utils/pal-templates';

// Services and stores
import {authService} from '../../services';
import {palStore, Pal} from '../../store';

import type {PalsHubPal} from '../../types/palshub';

export const PalsScreen: React.FC = observer(() => {
  const theme = useTheme();
  const styles = createStyles(theme);
  const l10n = useContext(L10nContext);

  // Navigation state
  const [activeAction, setActiveAction] = useState<BottomActionType>('search');

  // Search state
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [searchResults, setSearchResults] = useState<(PalsHubPal | Pal)[]>([]);

  // Sheet states
  const [showProfile, setShowProfile] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [showPalDetail, setShowPalDetail] = useState(false);
  const [selectedPal, setSelectedPal] = useState<PalsHubPal | null>(null);

  // Unified pal sheet state
  const [showPalSheet, setShowPalSheet] = useState(false);
  const [currentPal, setCurrentPal] = useState<Partial<Pal> | null>(null);

  // Loading state
  const [refreshing, setRefreshing] = useState(false);

  // Load initial data
  useEffect(() => {
    loadData();
  }, []);

  const handleCreatePal = (type: 'assistant' | 'roleplay' | 'video') => {
    let newPal: Partial<Pal>;

    switch (type) {
      case 'assistant':
        newPal = createNewAssistantPal();
        break;
      case 'roleplay':
        newPal = createNewRoleplayPal();
        break;
      case 'video':
        newPal = createNewVideoPal();
        break;
      default:
        newPal = createNewAssistantPal();
    }

    setCurrentPal(newPal);
    setShowPalSheet(true);
  };

  const loadData = async () => {
    try {
      if (authService.isAuthenticated) {
        await Promise.all([
          palStore.loadUserLibrary(),
          palStore.loadUserCreatedPals(),
        ]);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
    } catch (error) {
      console.error('Error refreshing:', error);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleActionPress = (action: BottomActionType) => {
    setActiveAction(action);

    switch (action) {
      case 'search':
        setIsSearchExpanded(!isSearchExpanded);
        break;
      case 'profile':
        if (authService.isAuthenticated) {
          setShowProfile(true);
        } else {
          setShowAuth(true);
        }
        break;
    }
  };

  const handlePalPress = (pal: PalsHubPal | Pal) => {
    handlePalByType(pal, {
      onLocalPal: localPal => {
        // Local pal - handle edit
        handleEditPal(localPal);
      },
      onPalsHubPal: palsHubPal => {
        // PalsHub pal - show detail sheet
        setSelectedPal(palsHubPal);
        setShowPalDetail(true);
      },
    });
  };

  const handleEditPal = (pal: Pal) => {
    const preparedPal = preparePalForEditing(pal);
    setCurrentPal(preparedPal);
    setShowPalSheet(true);
  };

  // Get filtered data based on current search
  const getFilteredData = (): (PalsHubPal | Pal)[] => {
    if (isSearchExpanded && searchResults.length > 0) {
      return searchResults;
    }

    const localPals = palStore.getLocalPals();
    const downloadedPals = palStore.getDownloadedPalsHubPals();

    return [...localPals, ...downloadedPals];
  };

  const renderPalCard = ({item}: {item: PalsHubPal | Pal}) => (
    <SquarePalCard
      pal={item}
      onPress={() => handlePalPress(item)}
      isLocal={isLocalPal(item)}
    />
  );

  const renderEmptyState = () => (
    <View style={styles.emptyState}>
      <PlusIcon stroke={theme.colors.onSurfaceVariant} width={48} height={48} />
      <Text style={styles.emptyStateText}>
        {'No Pals yet.\nCreate your first Pal using the + button!'}
      </Text>
    </View>
  );

  const filteredData = getFilteredData();

  return (
    <View style={styles.container}>
      {/* Expandable Search */}
      <ExpandableSearch
        isExpanded={isSearchExpanded}
        onToggle={() => setIsSearchExpanded(!isSearchExpanded)}
        onSearchResults={setSearchResults}
      />

      {/* Main Content */}
      <FlatList
        data={filteredData}
        keyExtractor={item => item.id}
        renderItem={renderPalCard}
        numColumns={2}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={renderEmptyState}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
        testID="pals-flat-list"
      />

      {/* Bottom Action Bar */}
      <BottomActionBar
        activeAction={activeAction}
        onActionPress={handleActionPress}
        onCreatePal={handleCreatePal}
        isAuthenticated={authService.isAuthenticated}
      />

      {/* Sheets */}

      {/* Profile Sheet */}
      {showProfile && (
        <ProfileSheet
          isVisible={showProfile}
          onClose={() => setShowProfile(false)}
          onSignInPress={() => setShowAuth(true)}
        />
      )}

      {/* Auth Sheet */}
      {showAuth && (
        <AuthSheet isVisible={showAuth} onClose={() => setShowAuth(false)} />
      )}

      {/* Palhub's Pal Detail Sheet */}
      {selectedPal && (
        <PalDetailSheet
          isVisible={showPalDetail}
          pal={selectedPal}
          onClose={() => {
            setShowPalDetail(false);
            setSelectedPal(null);
          }}
        />
      )}

      {/* Unified Pal Creation/Editing Sheet */}
      {showPalSheet && currentPal && (
        <PalSheet
          isVisible={showPalSheet}
          onClose={() => {
            setShowPalSheet(false);
            setCurrentPal(null);
          }}
          pal={currentPal}
        />
      )}
    </View>
  );
});

export default PalsScreen;
