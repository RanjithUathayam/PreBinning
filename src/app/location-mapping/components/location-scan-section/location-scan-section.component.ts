import { Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';

@Component({
    selector: 'app-lm-location-scan-section',
    templateUrl: './location-scan-section.component.html',
    styleUrls: ['./location-scan-section.component.scss'],
})
export class LocationScanSectionComponent {

    @Input() disabled = false;
    @Input() locationCode: string | null = null;
    @Input() palletCount = 0;

    @Output() locationScanned = new EventEmitter<string>();
    @Output() changeLocation = new EventEmitter<void>();

    @ViewChild('locationInput') locationInputRef!: ElementRef<HTMLInputElement>;

    onEnter(event: any) {
        const value = event.target.value;
        event.target.value = '';
        this.locationScanned.emit(value);
    }

    onScanButtonClick() {
        if (this.locationInputRef?.nativeElement) {
            const value = this.locationInputRef.nativeElement.value;
            this.locationInputRef.nativeElement.value = '';
            this.locationScanned.emit(value);
        }
    }

    onChangeClick() {
        this.changeLocation.emit();
    }

    focusInput() {
        setTimeout(() => this.locationInputRef?.nativeElement?.focus(), 0);
    }
}
