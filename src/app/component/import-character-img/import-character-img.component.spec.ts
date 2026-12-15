import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { ImportCharacterImgComponent } from './import-character-img.component';

describe('ImportCharacterImgComponent', () => {
  let component: ImportCharacterImgComponent;
  let fixture: ComponentFixture<ImportCharacterImgComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [ ImportCharacterImgComponent ]
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(ImportCharacterImgComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
