import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AlertController, ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { PreBinningApiService } from './services/pre-binning-api.service';
import { CurrentBoxItem, ParsedItemQr, WarehouseOption, WarehouseStockItem, isValidBoxNumber, parseItemQr } from './pre-binning.types';
import { BoxScanSectionComponent } from './components/box-scan-section/box-scan-section.component';
import { ItemScanSectionComponent } from './components/item-scan-section/item-scan-section.component';

@Component({
    selector: 'app-pre-binning',
    templateUrl: './pre-binning.page.html',
    styleUrls: ['./pre-binning.page.scss'],
})
export class PreBinningPage implements OnInit, OnDestroy {

    @ViewChild(BoxScanSectionComponent) boxScanSection!: BoxScanSectionComponent;
    @ViewChild(ItemScanSectionComponent) itemScanSection!: ItemScanSectionComponent;

    // header context
    currentUser: string = localStorage.getItem('UserName') || 'N/A';
    selectedStation: string = localStorage.getItem('DeviceID') || 'N/A';
    currentDateTime: Date = new Date();
    private clockTimer: any;

    // warehouse selection (step 1 — mandatory before anything else)
    warehouseList: WarehouseOption[] = [];
    loadingWarehouses = false;
    warehouseDropdownSelection: string | null = localStorage.getItem('PreBinningWarehouseCode') || null;
    selectedWarehouse: string | null = null;
    selectedWarehouseName: string | null = null;
    isWarehouseSelected = false;

    // warehouse stock
    warehouseStock: WarehouseStockItem[] = [];
    isLoading = false;
    private stockLoadedFor: string | null = null;
    private stockItemCodes = new Set<string>();
    private stockRequest?: Subscription;

    // current box
    currentBox: string | null = null;
    currentBoxItemGroup: string | null = null;
    currentBoxItems: CurrentBoxItem[] = [];
    currentBoxQty = 0;
    currentBoxStatus = '';
    isBoxScanned = false;
    isBoxCompleted = false;

    // scan / validation state
    scanning = false;
    validationMessage = '';
    validationLevel: 'success' | 'error' | 'warning' | '' = '';

    constructor(
        private preBinningApi: PreBinningApiService,
        private alertController: AlertController,
        private toastController: ToastController
    ) { }

    ngOnInit(): void {
        this.clockTimer = setInterval(() => this.currentDateTime = new Date(), 1000);
        this.loadWarehouses();
    }

    ngOnDestroy(): void {
        if (this.clockTimer) {
            clearInterval(this.clockTimer);
        }
        this.stockRequest?.unsubscribe();
    }

    loadWarehouses() {
        this.loadingWarehouses = true;
        this.preBinningApi.getWarehouses().subscribe({
            next: (res: any) => {
                this.loadingWarehouses = false;
                if (res && res.success) {
                    this.warehouseList = res.data || [];
                } else {
                    this.showToast(res?.message || 'Failed to load warehouse list.', 'danger');
                }
            },
            error: (err: any) => {
                this.loadingWarehouses = false;
                this.showToast(this.extractErrorMessage(err), 'danger');
            }
        });
    }

    formattedWarehouseLabel(): string {
        if (!this.selectedWarehouse) {
            return '';
        }
        return this.selectedWarehouseName ? `${this.selectedWarehouse} - ${this.selectedWarehouseName}` : this.selectedWarehouse;
    }

    continueWithWarehouse() {
        const chosen = this.warehouseDropdownSelection;
        if (!chosen) {
            this.setValidation('error', 'Please select a warehouse before continuing.');
            return;
        }

        const isChangingWarehouse = this.isWarehouseSelected && chosen !== this.selectedWarehouse;

        if (isChangingWarehouse && this.isBoxScanned) {
            if (this.currentBoxItems.length > 0) {
                this.setValidation('error', 'Please complete the current box before changing warehouse.', () => this.itemScanSection?.focusInput());
                return;
            }
            this.confirmWarehouseChange(chosen);
            return;
        }

        this.applySelectedWarehouse(chosen);
    }

    private async confirmWarehouseChange(chosen: string) {
        const alert = await this.alertController.create({
            header: 'A box scanning process is already in progress.',
            message: 'Changing the warehouse will clear the current box process. Do you want to continue?',
            buttons: [
                {
                    text: 'CANCEL',
                    cssClass: 'alert-button-inline',
                    handler: () => { this.warehouseDropdownSelection = this.selectedWarehouse; }
                },
                {
                    text: 'CHANGE WAREHOUSE',
                    cssClass: 'alert-button-inline',
                    handler: () => {
                        this.resetCurrentBox();
                        this.applySelectedWarehouse(chosen);
                    }
                }
            ],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    private applySelectedWarehouse(code: string) {
        const warehouse = this.warehouseList.find((w) => w.whsCode === code);
        this.selectedWarehouse = code;
        this.selectedWarehouseName = warehouse ? warehouse.whsName : null;
        this.warehouseDropdownSelection = code;
        this.isWarehouseSelected = true;
        localStorage.setItem('PreBinningWarehouseCode', code);
        this.loadWarehouseStock();
        this.setValidation('success', `Warehouse selected: ${this.formattedWarehouseLabel()}`);
        this.boxScanSection?.focusInput();
    }

    /**
     * Loads the full stock list for the selected warehouse.
     * `silent` refreshes in the background without showing the grid's loading row,
     * so the operator can keep scanning while it runs.
     */
    loadWarehouseStock(silent = false) {
        if (!this.selectedWarehouse) {
            return;
        }
        const whsCode = this.selectedWarehouse;
        if (!silent) {
            this.isLoading = true;
        }
        this.stockLoadedFor = null;
        this.stockRequest?.unsubscribe();
        this.stockRequest = this.preBinningApi.getWarehouseStock({ whsCode }).subscribe({
            next: (res: any) => {
                this.isLoading = false;
                if (res && res.success) {
                    this.warehouseStock = res.data || [];
                    this.rebuildStockIndex();
                    this.stockLoadedFor = whsCode;
                } else if (!silent) {
                    this.showToast(res?.message || 'Failed to load warehouse stock.', 'danger');
                }
            },
            error: (err: any) => {
                this.isLoading = false;
                if (!silent) {
                    this.showToast(this.extractErrorMessage(err), 'danger');
                }
            }
        });
    }

    private rebuildStockIndex() {
        this.stockItemCodes = new Set(this.warehouseStock.map((row) => row.itemCode));
    }

    /**
     * Warehouse-based check done locally against the loaded stock list.
     * Returns null when the stock list isn't loaded for the current warehouse,
     * in which case the backend stays the authority.
     */
    private isItemInWarehouseStock(itemCode: string): boolean | null {
        if (!this.selectedWarehouse || this.stockLoadedFor !== this.selectedWarehouse) {
            return null;
        }
        return this.stockItemCodes.has(itemCode);
    }

    /**
     * Applies a successful scan to the stock grid locally instead of reloading
     * the whole warehouse stock after every item.
     */
    private applyScanToStock(parsed: ParsedItemQr) {
        const index = this.warehouseStock.findIndex((row) => row.itemCode === parsed.itemCode && row.grnNo === parsed.grnNo);
        if (index === -1) {
            // New item for this warehouse (or a GRN not in the list) — pull fresh numbers in the background.
            this.loadWarehouseStock(true);
            return;
        }
        const row = this.warehouseStock[index];
        const updated: WarehouseStockItem = {
            ...row,
            binnedQty: (Number(row.binnedQty) || 0) + parsed.qty,
            balanceQty: (Number(row.balanceQty) || 0) - parsed.qty
        };
        this.warehouseStock = [...this.warehouseStock.slice(0, index), updated, ...this.warehouseStock.slice(index + 1)];
    }

    onBoxScanned(rawValue: string) {
        const boxQr = (rawValue || '').trim();
        if (this.scanning || !boxQr) {
            return;
        }

        if (!this.isWarehouseSelected || !this.selectedWarehouse) {
            this.setValidation('error', 'Please select a warehouse before continuing.');
            return;
        }

        if (!isValidBoxNumber(boxQr)) {
            this.setValidation('error', 'Invalid box number format.', () => this.boxScanSection?.focusInput());
            return;
        }

        this.scanning = true;
        this.preBinningApi.validateBox({ boxQr, whsCode: this.selectedWarehouse }).subscribe({
            next: (res: any) => {
                this.scanning = false;
                if (res && res.success) {
                    const data = res.data || {};
                    this.currentBox = data.boxNumber || boxQr;
                    this.currentBoxItemGroup = data.currentItemGroup || null;
                    this.currentBoxStatus = data.status || 'IN PROGRESS';
                    this.currentBoxItems = [];
                    this.currentBoxQty = 0;
                    this.isBoxScanned = true;
                    this.isBoxCompleted = false;
                    this.itemScanSection?.setPreview(null);
                    this.loadBoxItems(this.currentBox as string);
                    this.itemScanSection?.focusInput();
                } else {
                    this.setValidation('error', res?.message || 'Box validation failed.', () => this.boxScanSection?.focusInput());
                }
            },
            error: (err: any) => {
                this.scanning = false;
                if (err?.error?.code === 'BOX_ALREADY_COMPLETED') {
                    // Completed boxes can't be reopened, but they can still be deleted until they're mapped to a pallet.
                    this.presentDeleteBoxConfirm(boxQr, `Box ${boxQr} is already completed.`);
                    return;
                }
                this.setValidation('error', this.extractErrorMessage(err), () => this.boxScanSection?.focusInput());
            }
        });
    }

    /** Delete the box currently open on screen. */
    deleteCurrentBox() {
        if (!this.isBoxScanned || !this.currentBox || this.scanning) {
            return;
        }
        this.presentDeleteBoxConfirm(this.currentBox);
    }

    private async presentDeleteBoxConfirm(boxNumber: string, reason?: string) {
        const alert = await this.alertController.create({
            header: reason ? `${reason} Do you want to delete this box?` : `ARE YOU SURE TO DELETE BOX ${boxNumber}?`,
            message: 'All scanned items in this box will be removed and can be scanned again. Boxes already mapped to a pallet cannot be deleted.',
            buttons: [
                {
                    text: 'CANCEL',
                    cssClass: 'alert-button-inline',
                    handler: () => this.isBoxScanned ? this.itemScanSection?.focusInput() : this.boxScanSection?.focusInput()
                },
                {
                    text: 'DELETE BOX',
                    cssClass: 'alert-button-inline',
                    handler: () => this.confirmDeleteBox(boxNumber)
                }
            ],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    private confirmDeleteBox(boxNumber: string) {
        if (!this.selectedWarehouse) {
            return;
        }
        this.scanning = true;
        this.preBinningApi.deleteBox({ boxNumber, whsCode: this.selectedWarehouse }).subscribe({
            next: (res: any) => {
                this.scanning = false;
                if (res && res.success) {
                    this.showToast(`Box ${boxNumber} deleted successfully.`, 'success');
                    if (this.currentBox === boxNumber) {
                        this.resetCurrentBox();
                    }
                    this.isBoxCompleted = false;
                    this.setValidation('success', `Box ${boxNumber} deleted.`);
                    this.loadWarehouseStock();
                    this.boxScanSection?.focusInput();
                } else {
                    this.setValidation('error', res?.message || 'Failed to delete box.', () => this.boxScanSection?.focusInput());
                }
            },
            error: (err: any) => {
                this.scanning = false;
                this.setValidation('error', this.extractErrorMessage(err), () => this.boxScanSection?.focusInput());
            }
        });
    }

    loadBoxItems(boxNumber: string) {
        this.preBinningApi.getBoxItems(boxNumber).subscribe({
            next: (res: any) => {
                if (res && res.success && res.data) {
                    this.currentBoxItemGroup = res.data.itemGroup || this.currentBoxItemGroup;
                    this.currentBoxItems = (res.data.items || []).map((it: any) => ({
                        itemCode: it.itemCode,
                        type: it.type,
                        grnNo: it.grnNo,
                        itemGroup: it.itemGroup,
                        uniqueNumber: String(it.uniqueNumber),
                        qty: it.qty,
                        scanTime: it.scanTime || ''
                    }));
                    // Prefer the backend's totalQty, but fall back to summing the resumed
                    // items so a box being re-scanned never shows a stale/zero quantity.
                    const computedQty = this.currentBoxItems.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
                    this.currentBoxQty = res.data.totalQty ?? computedQty;

                    if (this.currentBoxItems.length > 0) {
                        this.setValidation('success', `Box ${boxNumber} already has ${this.currentBoxItems.length} item(s) scanned — Existing Qty: ${this.currentBoxQty}, Item Group: ${this.currentBoxItemGroup}. Continue scanning to add more.`);
                    } else {
                        this.setValidation('success', `Box ${boxNumber} ready for item scanning.`);
                    }
                } else {
                    this.setValidation('success', `Box ${boxNumber} ready for item scanning.`);
                }
            },
            error: () => {
                // non-fatal: backend couldn't return the resumed item list, keep locally tracked (empty) box state
                this.setValidation('success', `Box ${boxNumber} ready for item scanning.`);
            }
        });
    }

    onItemScanned(rawValue: string) {
        const raw = (rawValue || '').trim();
        if (this.scanning || !raw) {
            return;
        }

        if (!this.isBoxScanned || !this.currentBox) {
            this.setValidation('error', 'Please scan Box QR first.', () => this.boxScanSection?.focusInput());
            return;
        }

        const parsed = parseItemQr(raw);
        if (!parsed) {
            this.setValidation('error', 'Invalid Item QR format. Expected: ITEMCODE|TYPE|GRN NO|ITEMGROUP|UNIQUE NUMBER|QTY', () => this.itemScanSection?.focusInput());
            return;
        }

        this.itemScanSection?.setPreview(parsed);

        if (this.currentBoxItemGroup && parsed.itemGroup !== this.currentBoxItemGroup) {
            this.setValidation('error', `Invalid Item Group. Current Box Item Group: ${this.currentBoxItemGroup}. Scanned Item Group: ${parsed.itemGroup}. Only ${this.currentBoxItemGroup} items are allowed in this box.`, () => this.itemScanSection?.focusInput());
            return;
        }

        const payload = {
            boxNumber: this.currentBox,
            itemCode: parsed.itemCode,
            type: parsed.type,
            grnNo: parsed.grnNo,
            itemGroup: parsed.itemGroup,
            uniqueNumber: parsed.uniqueNumber,
            qty: parsed.qty,
            whsCode: this.selectedWarehouse as string
        };

        // Warehouse-based check against the already loaded stock: if the item isn't in this
        // warehouse, ask before calling the API instead of waiting for an ITEM_NOT_AVAILABLE round trip.
        if (this.isItemInWarehouseStock(parsed.itemCode) === false) {
            this.presentItemNotAvailableAlert(payload, parsed);
            return;
        }

        // Unique Number is not, by itself, a valid duplicate key (ItemCode + GRNNo + UniqueNumber is) —
        // the backend is the sole authority on whether this combination has already been scanned.
        this.submitItemScan(payload, parsed);
    }

    private submitItemScan(
        payload: { boxNumber: string; itemCode: string; type: string; grnNo: string; itemGroup: string; uniqueNumber: string; qty: number; whsCode: string; confirmNewItem?: boolean },
        parsed: ParsedItemQr
    ) {
        this.scanning = true;
        this.preBinningApi.scanItem(payload).subscribe({
            next: (res: any) => {
                this.scanning = false;
                if (res && res.success) {
                    const data = res.data || {};
                    this.currentBoxItems = [...this.currentBoxItems, { ...parsed, scanTime: this.formatTime(new Date()) }];
                    this.currentBoxItemGroup = this.currentBoxItemGroup || parsed.itemGroup;
                    this.currentBoxQty = data.boxTotalQty ?? (this.currentBoxQty + parsed.qty);
                    const message = data.isNewItemInWarehouse
                        ? `Item Added as New Warehouse Item — ${parsed.itemCode} / Unique No: ${parsed.uniqueNumber} / Qty: ${parsed.qty}`
                        : `Item Added Successfully — ${parsed.itemCode} / Unique No: ${parsed.uniqueNumber} / Qty: ${parsed.qty}`;
                    this.showToast(message, 'success');
                    this.setValidation('success', 'Item added successfully.');
                    this.applyScanToStock(parsed);
                    this.itemScanSection?.focusInput();
                } else if (res?.code === 'DUPLICATE_ITEM_UNIQUE_NUMBER') {
                    this.presentDuplicateItemAlert(parsed.itemCode, parsed.grnNo, parsed.uniqueNumber, () => this.itemScanSection?.focusInput());
                } else {
                    this.setValidation('error', res?.message || 'Item scan failed.', () => this.itemScanSection?.focusInput());
                }
            },
            error: (err: any) => {
                this.scanning = false;
                if (err?.error?.code === 'ITEM_NOT_AVAILABLE' && !payload.confirmNewItem) {
                    this.presentItemNotAvailableAlert(payload, parsed);
                    return;
                }
                const msg = this.extractErrorMessage(err);
                this.setValidation('error', msg, () => this.itemScanSection?.focusInput());
                if (err?.status === 409) {
                    this.loadWarehouseStock();
                }
            }
        });
    }

    private async presentItemNotAvailableAlert(
        payload: { boxNumber: string; itemCode: string; type: string; grnNo: string; itemGroup: string; uniqueNumber: string; qty: number; whsCode: string },
        parsed: ParsedItemQr
    ) {
        const alert = await this.alertController.create({
            header: `Item ${payload.itemCode} is not available in warehouse ${payload.whsCode}.`,
            message: 'This item has no existing stock in this warehouse. Add it as a new item for this warehouse and continue scanning?',
            buttons: [
                {
                    text: 'CANCEL',
                    cssClass: 'alert-button-inline',
                    handler: () => this.itemScanSection?.focusInput()
                },
                {
                    text: 'ADD AS NEW ITEM',
                    cssClass: 'alert-button-inline',
                    handler: () => this.submitItemScan({ ...payload, confirmNewItem: true }, parsed)
                }
            ],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    async completeBox() {
        if (!this.isBoxScanned || !this.currentBox) {
            return;
        }
        if (this.currentBoxItems.length === 0) {
            this.setValidation('error', 'Add at least one item before completing the box.', () => this.itemScanSection?.focusInput());
            return;
        }

        const alert = await this.alertController.create({
            header: 'ARE YOU SURE TO COMPLETE THIS BOX?',
            buttons: [
                { text: 'Yes', cssClass: 'alert-button-inline', handler: () => this.confirmCompleteBox() },
                { text: 'No', cssClass: 'alert-button-inline', handler: () => this.itemScanSection?.focusInput() }
            ],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    private confirmCompleteBox() {
        if (!this.currentBox || !this.selectedWarehouse) {
            return;
        }
        this.scanning = true;
        this.preBinningApi.completeBox({ boxNumber: this.currentBox, whsCode: this.selectedWarehouse }).subscribe({
            next: (res: any) => {
                this.scanning = false;
                if (res && res.success) {
                    this.showToast('Box completed successfully.', 'success');
                    this.resetCurrentBox();
                    this.isBoxCompleted = true;
                    this.loadWarehouseStock();
                } else {
                    this.setValidation('error', res?.message || 'Failed to complete box.', () => this.itemScanSection?.focusInput());
                }
            },
            error: (err: any) => {
                this.scanning = false;
                this.setValidation('error', this.extractErrorMessage(err), () => this.itemScanSection?.focusInput());
            }
        });
    }

    private resetCurrentBox() {
        this.currentBox = null;
        this.currentBoxItemGroup = null;
        this.currentBoxItems = [];
        this.currentBoxQty = 0;
        this.currentBoxStatus = '';
        this.isBoxScanned = false;
        this.validationMessage = '';
        this.validationLevel = '';
        this.itemScanSection?.setPreview(null);
        this.boxScanSection?.focusInput();
    }

    private setValidation(level: 'success' | 'error' | 'warning', message: string, onDismiss?: () => void) {
        this.validationLevel = level;
        this.validationMessage = message;
        if (level === 'error') {
            this.presentValidationAlert(message, onDismiss);
        }
    }

    private async presentDuplicateItemAlert(itemCode: string, grnNo: string, uniqueNumber: string, onDismiss?: () => void) {
        const message = `Item Code: ${itemCode}<br>GRN No: ${grnNo}<br>Unique No: ${uniqueNumber}<br><br>This Item Code + GRN No + Unique Number has already been scanned.`;
        this.validationLevel = 'error';
        this.validationMessage = `Duplicate Item Scan. Item Code: ${itemCode}, GRN No: ${grnNo}, Unique No: ${uniqueNumber}. This Item Code + GRN No + Unique Number has already been scanned.`;
        const alert = await this.alertController.create({
            header: 'Duplicate Item Scan',
            message,
            buttons: [{
                text: 'OK',
                cssClass: 'alert-button-confirm',
                handler: () => { onDismiss?.(); }
            }],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    private async presentValidationAlert(message: string, onDismiss?: () => void) {
        const alert = await this.alertController.create({
            header: message,
            buttons: [{
                text: 'OK',
                cssClass: 'alert-button-confirm',
                handler: () => { onDismiss?.(); }
            }],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    private async showToast(message: string, color: 'success' | 'danger' | 'warning') {
        const toast = await this.toastController.create({ message, duration: 2500, color, position: 'top' });
        await toast.present();
    }

    private extractErrorMessage(err: any): string {
        if (err?.error?.message) {
            return err.error.message;
        }
        if (err?.status === 401) {
            return 'Unauthorized. Please log in again.';
        }
        if (err?.status === 403) {
            return 'You do not have permission to perform this action.';
        }
        if (err?.status === 404) {
            return 'Requested resource was not found.';
        }
        if (err?.status === 409) {
            return 'This box/item was just changed by another scanner. Stock has been refreshed.';
        }
        if (err?.status === 0) {
            return 'Network error. Please check your connection.';
        }
        return err?.message || 'Something went wrong.';
    }

    private formatTime(date: Date): string {
        return date.toLocaleTimeString('en-GB', { hour12: false });
    }
}
