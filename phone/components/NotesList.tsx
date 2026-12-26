import React, { useCallback, useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Alert,
  TextInput,
  Modal,
  RefreshControl,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { FileEntry, FileSortMode } from '@/types';
import { FILE_SORT_OPTIONS } from '@/lib/file-sort';
import { rename, trashFile } from '@/lib/file-system';
import { createdDates } from '@/lib/created-dates';
import { displayPath } from '@/lib/display-path';

interface NotesListProps {
  files: FileEntry[];
  sortMode: FileSortMode;
  onSortChange: (mode: FileSortMode) => void;
  currentDir: string;
  vaultPath: string;
  onFilePress: (file: FileEntry) => void;
  onFolderPress: (folder: FileEntry) => void;
  onNavigateUp: () => void;
  onRefresh: () => void;
  isAtRoot: boolean;
  /** Shown beside the count of items, as the Git sync status (components/SyncProgress.tsx). */
  syncStatus?: React.ReactNode;
}

export default function NotesList({
  files,
  sortMode,
  onSortChange,
  currentDir,
  vaultPath,
  onFilePress,
  onFolderPress,
  onNavigateUp,
  onRefresh,
  isAtRoot,
  syncStatus,
}: NotesListProps) {
  const { colors } = useTheme();
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [sortVisible, setSortVisible] = useState(false);
  const sortLabel = FILE_SORT_OPTIONS.find((option) => option.mode === sortMode)?.label ?? FILE_SORT_OPTIONS[0].label;

  const folderName = useMemo(() => {
    if (isAtRoot) return null;
    const parts = currentDir.replace(/\/$/, '').split('/');
    return displayPath(parts[parts.length - 1]);
  }, [currentDir, isAtRoot]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    onRefresh();
    setTimeout(() => setRefreshing(false), 300);
  }, [onRefresh]);

  const handleLongPress = useCallback((entry: FileEntry) => {
    Alert.alert(
      entry.name,
      undefined,
      [
        {
          text: 'Rename',
          onPress: () => {
            setRenameTarget(entry);
            setRenameValue(entry.name);
          },
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              `Move to Trash?`,
              entry.isDirectory
                ? `"${entry.name}" and everything in it will be moved to the trash and can be restored.`
                : `"${entry.name}" will be moved to the trash and can be restored.`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Move to Trash',
                  style: 'destructive',
                  onPress: () => {
                    if (!trashFile(entry.path, vaultPath)) {
                      Alert.alert('Not deleted', `"${entry.name}" could not be moved to the trash.`);
                    }
                    onRefresh();
                  },
                },
              ]
            );
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }, [onRefresh, vaultPath]);

  const handleRename = useCallback(() => {
    if (!renameTarget || !renameValue.trim()) return;
    const newName = renameValue.trim();
    if (rename(renameTarget.path, newName)) {
      // The created dates go with the note, or with the notes in the folder.
      const dates = createdDates(vaultPath);
      dates?.renamed(renameTarget.path, newName);
      dates?.save();
    }
    setRenameTarget(null);
    onRefresh();
  }, [renameTarget, renameValue, onRefresh, vaultPath]);

  const renderItem = useCallback(
    ({ item }: { item: FileEntry }) => {
      if (item.isDirectory) {
        return (
          <TouchableOpacity
            style={styles.item}
            onPress={() => onFolderPress(item)}
            onLongPress={() => handleLongPress(item)}
            activeOpacity={0.6}
          >
            <View style={[styles.folderIcon, { backgroundColor: colors.blue + '15' }]}>
              <Ionicons name="folder" size={20} color={colors.blue} />
            </View>
            <Text style={[styles.itemName, { color: colors.textPrimary }]} numberOfLines={1}>
              {item.name}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        );
      }

      const displayName = item.name.replace(/\.(md|markdown)$/i, '');
      return (
        <TouchableOpacity
          style={styles.item}
          onPress={() => onFilePress(item)}
          onLongPress={() => handleLongPress(item)}
          activeOpacity={0.6}
        >
          <View style={[styles.fileIcon, { backgroundColor: colors.bgTertiary }]}>
            <Ionicons name="document-text-outline" size={20} color={colors.textSecondary} />
          </View>
          <Text style={[styles.itemName, { color: colors.textPrimary }]} numberOfLines={1}>
            {displayName}
          </Text>
        </TouchableOpacity>
      );
    },
    [colors, onFilePress, onFolderPress, handleLongPress]
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={files}
        keyExtractor={(item) => item.path}
        renderItem={renderItem}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.blue}
            colors={[colors.blue]}
            progressBackgroundColor={colors.bgTertiary}
          />
        }
        ListHeaderComponent={
          <>
            {!isAtRoot && (
              <TouchableOpacity style={[styles.backRow, { borderBottomColor: colors.bgTertiary }]} onPress={onNavigateUp}>
                <Ionicons name="chevron-back" size={20} color={colors.blue} />
                <Text style={[styles.backText, { color: colors.blue }]}>Back</Text>
                <Text style={[styles.folderTitle, { color: colors.textMuted }]} numberOfLines={1}>
                  {folderName}
                </Text>
              </TouchableOpacity>
            )}
            {files.length > 0 && (
              <View style={[styles.sortRow, { borderBottomColor: colors.bgTertiary }]}>
                <View style={styles.countRow}>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{files.length} items</Text>
                  {syncStatus}
                </View>
                <TouchableOpacity
                  style={styles.sortBtn}
                  onPress={() => setSortVisible(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`Change sort order, ${sortLabel}`}
                >
                  <Ionicons name="swap-vertical" size={14} color={colors.textMuted} />
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{sortLabel}</Text>
                  <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            )}
          </>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="document-text-outline" size={48} color={colors.border} />
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>No notes yet</Text>
            <Text style={[styles.emptyHint, { color: colors.border }]}>
              Tap + to create your first note
            </Text>
          </View>
        }
        contentContainerStyle={files.length === 0 ? styles.emptyList : undefined}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: colors.bgTertiary }]} />}
      />

      <Modal
        visible={sortVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSortVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalDialog, styles.sortDialog, { backgroundColor: colors.bgTertiary }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Sort by</Text>
            <ScrollView>
              {FILE_SORT_OPTIONS.map(({ mode, label }) => (
                <TouchableOpacity
                  key={mode}
                  style={styles.sortOption}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: mode === sortMode }}
                  onPress={() => {
                    onSortChange(mode);
                    setSortVisible(false);
                  }}
                >
                  <Text style={[styles.sortOptionLabel, { color: colors.textPrimary }]}>{label}</Text>
                  {mode === sortMode && <Ionicons name="checkmark" size={20} color={colors.blue} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setSortVisible(false)}>
              <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Rename modal */}
      <Modal
        visible={renameTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalDialog, { backgroundColor: colors.bgTertiary }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Rename</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.bgPrimary, color: colors.textPrimary, borderColor: colors.border }]}
              value={renameValue}
              onChangeText={setRenameValue}
              autoFocus
              selectTextOnFocus
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.blue}
              onSubmitEditing={handleRename}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setRenameTarget(null)}
              >
                <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirm, { backgroundColor: colors.blue }]}
                onPress={handleRename}
              >
                <Text style={[styles.modalConfirmText, { color: colors.bgPrimary }]}>Rename</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 14,
  },
  folderIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fileIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
  },
  separator: {
    height: 1,
    marginLeft: 70,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 4,
  },
  sortDialog: {
    maxHeight: '90%',
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: 8,
  },
  sortOptionLabel: {
    flex: 1,
    fontSize: 15,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backText: {
    fontSize: 15,
    fontWeight: '500',
  },
  folderTitle: {
    fontSize: 15,
    marginLeft: 8,
    flex: 1,
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 80,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 8,
  },
  emptyHint: {
    fontSize: 14,
  },
  emptyList: {
    flex: 1,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  modalDialog: {
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
  },
  modalInput: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    borderWidth: 1,
    marginBottom: 20,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  modalCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  modalCancelText: {
    fontSize: 15,
  },
  modalConfirm: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
