import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { LocationMappingPage } from './location-mapping.page';
import { SharedModule } from '../shared/shared.module';
import { LocationMappingPageRoutingModule } from './location-mapping-routing.module';
import { LocationScanSectionComponent } from './components/location-scan-section/location-scan-section.component';
import { PalletScanSectionComponent } from './components/pallet-scan-section/pallet-scan-section.component';
import { ScannedPalletsGridComponent } from './components/scanned-pallets-grid/scanned-pallets-grid.component';
import { RecentMappingsGridComponent } from './components/recent-mappings-grid/recent-mappings-grid.component';

@NgModule({
    imports: [
        CommonModule,
        FormsModule,
        IonicModule,
        LocationMappingPageRoutingModule,
        SharedModule,
    ],
    declarations: [
        LocationMappingPage,
        LocationScanSectionComponent,
        PalletScanSectionComponent,
        ScannedPalletsGridComponent,
        RecentMappingsGridComponent,
    ]
})
export class LocationMappingPageModule { }
