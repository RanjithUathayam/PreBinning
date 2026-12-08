import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'src/environments/environment';

@Injectable({
    providedIn: 'root'
})
export class LocationMappingApiService {

    baseURL = environment.baseURL;

    constructor(private http: HttpClient) { }

    private getHeaders(): HttpHeaders {
        const token = localStorage.getItem('Token');
        return new HttpHeaders().set('authenticatetoken', token || '');
    }

    /** Scan check for one pallet (read only): completed pallet mapping, not already in a location. */
    validatePallet(palletId: string): Observable<any> {
        return this.http.get(this.baseURL + 'location-mapping/map/pallet/' + encodeURIComponent(palletId), { headers: this.getHeaders() });
    }

    /** Complete: maps every scanned pallet to the scanned location and creates inventory (all-or-nothing). */
    completeMapping(payload: { locationCode: string; palletIds: string[] }): Observable<any> {
        return this.http.post(this.baseURL + 'location-mapping/map', payload, { headers: this.getHeaders() });
    }
}
