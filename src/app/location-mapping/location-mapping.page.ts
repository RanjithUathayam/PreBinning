import { AfterViewInit, Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AlertController, ToastController } from '@ionic/angular';
import { LocationMappingApiService } from './services/location-mapping-api.service';
import { MappedLocationEntry, ScannedPallet } from './location-mapping.types';
import { LocationScanSectionComponent } from './components/location-scan-section/location-scan-section.component';
import { PalletScanSectionComponent } from './components/pallet-scan-section/pallet-scan-section.component';

const MAX_LOCATION_CODE_LENGTH = 150;

/**
 * Location Mapping — no Location Master.
 * Scan Location QR (not validated) -> scan one or more Pallet QRs -> Complete.
 * Complete maps all scanned pallets to the location and creates their inventory in one call.
 */
@Component({
    selector: 'app-location-mapping',
    templateUrl: './location-mapping.page.html',
    styleUrls: ['./location-mapping.page.scss'],
})
export class LocationMappingPage implements OnInit, AfterViewInit, OnDestroy {

    @ViewChild(LocationScanSectionComponent) locationScanSection!: LocationScanSectionComponent;
    @ViewChild(PalletScanSectionComponent) palletScanSection!: PalletScanSectionComponent;

    // header context
    currentUser: string = localStorage.getItem('UserName') || 'N/A';
    selectedStation: string = localStorage.getItem('DeviceID') || 'N/A';
    currentDateTime: Date = new Date();
    private clockTimer: any;

    // step 1 — location
    locationCode: string | null = null;

    // step 2 — pallets
    scannedPallets: ScannedPallet[] = [];
    scanning = false;

    // step 3 — complete
    completing = false;

    // continuous workflow visibility
    recentMappings: MappedLocationEntry[] = [];

    // validation banner
    validationMessage = '';
    validationLevel: 'success' | 'error' | 'warning' | '' = '';

    constructor(
        private locationMappingApi: LocationMappingApiService,
        private alertController: AlertController,
        private toastController: ToastController
    ) { }

    ngOnInit(): void {
        this.clockTimer = setInterval(() => this.currentDateTime = new Date(), 1000);
    }

    ngAfterViewInit(): void {
        this.locationScanSection?.focusInput();
    }

    ngOnDestroy(): void {
        if (this.clockTimer) {
            clearInterval(this.clockTimer);
        }
    }

    get busy(): boolean {
        return this.scanning || this.completing;
    }

    onLocationScanned(rawValue: string) {
        const locationCode = (rawValue || '').trim();
        if (this.busy || !locationCode || this.locationCode) {
            return;
        }
        if (locationCode.length > MAX_LOCATION_CODE_LENGTH) {
            this.setValidation('error', `Location QR is too long (max ${MAX_LOCATION_CODE_LENGTH} characters).`, () => this.locationScanSection?.focusInput());
            return;
        }

        this.locationCode = locationCode;
        this.scannedPallets = [];
        this.setValidation('success', `Location ${locationCode} scanned. Scan pallet QR(s).`);
        this.palletScanSection?.focusInput();
    }

    async onChangeLocation() {
        if (this.busy) {
            return;
        }
        if (this.scannedPallets.length === 0) {
            this.resetLocation();
            return;
        }

        const alert = await this.alertController.create({
            header: 'ARE YOU SURE TO CHANGE LOCATION?',
            message: `${this.scannedPallets.length} scanned pallet(s) for ${this.locationCode} will not be saved.`,
            buttons: [
                { text: 'Yes, Change', cssClass: 'alert-button-inline', handler: () => this.resetLocation() },
                { text: 'No', cssClass: 'alert-button-inline', handler: () => this.palletScanSection?.focusInput() }
            ],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    onPalletScanned(rawValue: string) {
        const palletId = (rawValue || '').trim();
        if (this.busy || !palletId) {
            return;
        }

        if (!this.locationCode) {
            this.setValidation('error', 'Please scan the Location QR before scanning a pallet.', () => this.locationScanSection?.focusInput());
            return;
        }

        const isDuplicateLocal = this.scannedPallets.some((p) => p.palletId.toUpperCase() === palletId.toUpperCase());
        if (isDuplicateLocal) {
            this.setValidation('error', `Pallet ${palletId} is already scanned for this location.`, () => this.palletScanSection?.focusInput());
            return;
        }

        this.scanning = true;
        this.locationMappingApi.validatePallet(palletId).subscribe({
            next: (res: any) => {
                this.scanning = false;
                if (res && res.success) {
                    const data = res.data || {};
                    const scannedId = data.palletId || palletId;
                    // the API may return a different spelling of the same id — re-check before adding
                    if (this.scannedPallets.some((p) => p.palletId.toUpperCase() === scannedId.toUpperCase())) {
                        this.setValidation('error', `Pallet ${scannedId} is already scanned for this location.`, () => this.palletScanSection?.focusInput());
                        return;
                    }
                    this.scannedPallets = [...this.scannedPallets, {
                        palletId: scannedId,
                        palletMappingId: data.palletMappingId,
                        warehouseCode: data.warehouseCode || null,
                        boxCount: data.boxCount || 0,
                        totalQty: data.totalQty || 0,
                        scannedTime: this.formatTime(new Date())
                    }];
                    this.setValidation('success', `Pallet ${scannedId} added. ${this.scannedPallets.length} pallet(s) scanned for ${this.locationCode}.`);
                    this.palletScanSection?.focusInput();
                } else {
                    this.setValidation('error', res?.message || 'Pallet validation failed.', () => this.palletScanSection?.focusInput());
                }
            },
            error: (err: any) => {
                this.scanning = false;
                this.setValidation('error', this.extractErrorMessage(err), () => this.palletScanSection?.focusInput());
            }
        });
    }

    onRemovePallet(palletId: string) {
        if (this.busy) {
            return;
        }
        this.scannedPallets = this.scannedPallets.filter((p) => p.palletId !== palletId);
        this.setValidation('warning', `Pallet ${palletId} removed. ${this.scannedPallets.length} pallet(s) scanned for ${this.locationCode}.`);
        this.palletScanSection?.focusInput();
    }

    async completeMapping() {
        if (!this.locationCode || this.busy) {
            return;
        }
        if (this.scannedPallets.length === 0) {
            this.setValidation('error', 'Scan at least one pallet before completing.', () => this.palletScanSection?.focusInput());
            return;
        }

        const alert = await this.alertController.create({
            header: 'ARE YOU SURE TO COMPLETE THIS LOCATION?',
            message: `${this.scannedPallets.length} pallet(s) will be mapped to ${this.locationCode}.`,
            buttons: [
                { text: 'Yes', cssClass: 'alert-button-inline', handler: () => this.confirmCompleteMapping() },
                { text: 'No', cssClass: 'alert-button-inline', handler: () => this.palletScanSection?.focusInput() }
            ],
            cssClass: 'custom-alert'
        });
        await alert.present();
    }

    private confirmCompleteMapping() {
        if (!this.locationCode || this.busy || this.scannedPallets.length === 0) {
            return;
        }

        const locationCode = this.locationCode;
        const pallets = this.scannedPallets;

        this.completing = true;
        this.locationMappingApi.completeMapping({
            locationCode,
            palletIds: pallets.map((p) => p.palletId)
        }).subscribe({
            next: (res: any) => {
                this.completing = false;
                if (res && res.success) {
                    const data = res.data || {};
                    const mappedTime = this.formatTime(new Date());
                    const mapped: any[] = data.pallets && data.pallets.length ? data.pallets : pallets;
                    const entries: MappedLocationEntry[] = mapped.map((p: any) => ({
                        palletId: p.palletId,
                        locationCode: data.locationCode || locationCode,
                        warehouseCode: p.warehouseCode || null,
                        boxCount: p.boxCount || 0,
                        totalQty: p.totalQty || 0,
                        mappedTime
                    }));
                    this.recentMappings = [...entries, ...this.recentMappings];
                    this.showToast(`${entries.length} pallet(s) mapped to ${locationCode} successfully.`, 'success');
                    this.resetLocation();
                    this.setValidation('success', `${entries.length} pallet(s) mapped to ${locationCode}. Scan the next Location QR.`);
                } else {
                    this.setValidation('error', res?.message || 'Failed to complete location mapping.', () => this.palletScanSection?.focusInput());
                }
            },
            error: (err: any) => {
                this.completing = false;
                const palletId = err?.error?.palletId;
                const message = this.extractErrorMessage(err) + (palletId ? `\nRemove pallet ${palletId} and complete again.` : '');
                this.setValidation('error', message, () => this.palletScanSection?.focusInput());
            }
        });
    }

    private resetLocation() {
        this.locationCode = null;
        this.scannedPallets = [];
        this.validationMessage = '';
        this.validationLevel = '';
        this.locationScanSection?.focusInput();
    }

    private setValidation(level: 'success' | 'error' | 'warning', message: string, onDismiss?: () => void) {
        this.validationLevel = level;
        this.validationMessage = message;
        if (level === 'error') {
            this.presentValidationAlert(message, onDismiss);
        }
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
            return 'This pallet was just changed by another scanner. Please retry.';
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
